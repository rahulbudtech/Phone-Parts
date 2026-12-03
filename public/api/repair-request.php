<?php
/**
 * Secure repair lead endpoint for static cPanel hosting.
 * Zoho secrets are loaded from OUTSIDE the web root — never from the browser.
 */
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
  http_response_code(204);
  exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
  http_response_code(405);
  echo json_encode(['error' => 'Method not allowed']);
  exit;
}

function load_zoho_config(): array {
  // Prefer home-dir config (outside every public site folder)
  $candidates = [
    dirname(__DIR__, 2) . '/zoho-config.php', // /home/USER/zoho-config.php
    dirname(__DIR__, 2) . '/private/zoho-config.php',
    // Last resort only — still blocked from HTTP by api/.htaccess
    __DIR__ . '/zoho-config.php',
  ];

  foreach ($candidates as $path) {
    if (is_readable($path)) {
      $config = require $path;
      if (is_array($config)) {
        return $config;
      }
    }
  }

  throw new RuntimeException('Server configuration is missing');
}

function split_name(string $fullName): array {
  $parts = preg_split('/\s+/', trim($fullName), -1, PREG_SPLIT_NO_EMPTY) ?: [];
  if (count($parts) === 0) {
    return ['', 'Website Lead'];
  }
  if (count($parts) === 1) {
    return ['', $parts[0]];
  }
  $last = array_pop($parts);
  return [implode(' ', $parts), $last];
}

function http_json(string $url, string $method, array $headers, $body, bool $form = false): array {
  $ch = curl_init($url);
  $payload = $form ? $body : (is_string($body) ? $body : json_encode($body));

  curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_TIMEOUT => 25,
    CURLOPT_CONNECTTIMEOUT => 10,
  ]);

  $raw = curl_exec($ch);
  $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $err = curl_error($ch);
  curl_close($ch);

  if ($raw === false) {
    throw new RuntimeException('Upstream request failed');
  }

  $decoded = json_decode($raw, true);
  return [
    'status' => $status,
    'json' => is_array($decoded) ? $decoded : null,
    'raw' => $raw,
    'curl_error' => $err,
  ];
}

try {
  $config = load_zoho_config();

  $clientId = trim((string) ($config['ZOHO_CLIENT_ID'] ?? ''));
  $clientSecret = trim((string) ($config['ZOHO_CLIENT_SECRET'] ?? ''));
  $refreshToken = trim((string) ($config['ZOHO_REFRESH_TOKEN'] ?? ''));
  $accountsUrl = rtrim((string) ($config['ZOHO_ACCOUNTS_URL'] ?? 'https://accounts.zoho.com.au'), '/');
  $apiDomain = rtrim((string) ($config['ZOHO_API_DOMAIN'] ?? 'https://www.zohoapis.com.au'), '/');
  $leadSource = trim((string) ($config['ZOHO_LEAD_SOURCE'] ?? 'Website')) ?: 'Website';
  $sheetUrl = trim((string) ($config['GOOGLE_SHEET_WEBHOOK_URL'] ?? ''));

  if ($clientId === '' || $clientSecret === '' || $refreshToken === '') {
    throw new RuntimeException('Server configuration is incomplete');
  }

  $raw = file_get_contents('php://input');
  $data = json_decode($raw ?: '', true);
  if (!is_array($data)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid JSON body']);
    exit;
  }

  $brand = trim((string) ($data['brand'] ?? ''));
  $model = trim((string) ($data['model'] ?? ''));
  $issue = trim((string) ($data['issue'] ?? ''));
  $description = trim((string) ($data['description'] ?? ''));
  $name = trim((string) ($data['name'] ?? ''));
  $email = trim((string) ($data['email'] ?? ''));
  $phone = trim((string) ($data['phone'] ?? ''));

  if ($brand === '' || $model === '' || $issue === '' || $name === '' || $email === '' || $phone === '') {
    http_response_code(400);
    echo json_encode(['error' => 'Missing required fields']);
    exit;
  }

  if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid email']);
    exit;
  }

  // 1) Refresh access token (secrets never leave the server)
  $tokenRes = http_json(
    $accountsUrl . '/oauth/v2/token',
    'POST',
    ['Content-Type: application/x-www-form-urlencoded'],
    http_build_query([
      'grant_type' => 'refresh_token',
      'client_id' => $clientId,
      'client_secret' => $clientSecret,
      'refresh_token' => $refreshToken,
    ]),
    true
  );

  $accessToken = $tokenRes['json']['access_token'] ?? null;
  if ($tokenRes['status'] < 200 || $tokenRes['status'] >= 300 || !$accessToken) {
    error_log('Zoho token refresh failed (status ' . $tokenRes['status'] . ')');
    throw new RuntimeException('Failed to authenticate with CRM');
  }

  if (!empty($tokenRes['json']['api_domain'])) {
    $apiDomain = rtrim((string) $tokenRes['json']['api_domain'], '/');
  }

  [$firstName, $lastName] = split_name($name);
  $makeModel = trim($brand . ' - ' . $model);
  $lead = [
    'Last_Name' => $lastName,
    'Email' => $email,
    'Phone' => $phone,
    'Lead_Source' => $leadSource,
    'What_is_the_make_model_of_your_phone' => $makeModel,
    'Problem_Details' => $issue,
    'Problem_Description' => $description !== '' ? $description : ($issue . ' — ' . $makeModel),
  ];
  if ($firstName !== '') {
    $lead['First_Name'] = $firstName;
  }

  // 2) Create Zoho lead
  $leadRes = http_json(
    $apiDomain . '/crm/v2/Leads',
    'POST',
    [
      'Authorization: Zoho-oauthtoken ' . $accessToken,
      'Content-Type: application/json',
    ],
    ['data' => [$lead]]
  );

  $first = $leadRes['json']['data'][0] ?? null;
  if ($leadRes['status'] < 200 || $leadRes['status'] >= 300 || ($first['status'] ?? '') !== 'success') {
    error_log('Zoho lead create failed (status ' . $leadRes['status'] . ')');
    throw new RuntimeException('Failed to save request to CRM');
  }

  $zohoLeadId = $first['details']['id'] ?? null;

  // 3) Optional Google Sheets backup (server-side only)
  $googleSheets = false;
  if ($sheetUrl !== '') {
    try {
      $sheetRes = http_json(
        $sheetUrl,
        'POST',
        ['Content-Type: application/json'],
        [
          'date' => (new DateTime('now', new DateTimeZone('Pacific/Auckland')))->format('j M Y, g:i a'),
          'brand' => $brand,
          'model' => $model,
          'issue' => $issue,
          'description' => $description,
          'name' => $name,
          'email' => $email,
          'phone' => $phone,
        ]
      );
      $googleSheets = $sheetRes['status'] >= 200 && $sheetRes['status'] < 400;
    } catch (Throwable $e) {
      $googleSheets = false;
    }
  }

  echo json_encode([
    'success' => true,
    'zohoLeadId' => $zohoLeadId,
    'googleSheets' => $googleSheets,
  ]);
} catch (Throwable $e) {
  // Never return secrets, tokens, or upstream raw bodies to the browser
  error_log('repair-request.php: ' . $e->getMessage());
  http_response_code(500);
  echo json_encode(['error' => 'Failed to save request. Please try again later.']);
}
