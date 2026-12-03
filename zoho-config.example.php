<?php
/**
 * Copy this file OUTSIDE the website folder on the server:
 *
 *   /home/phonepartsco/zoho-config.php
 *
 * Do NOT put it inside repairs.phoneparts.co.nz / public_html / out.
 * Do NOT commit the real zoho-config.php to git.
 */
return [
  'ZOHO_CLIENT_ID' => '',
  'ZOHO_CLIENT_SECRET' => '',
  'ZOHO_REFRESH_TOKEN' => '',
  'ZOHO_ACCOUNTS_URL' => 'https://accounts.zoho.com.au',
  'ZOHO_API_DOMAIN' => 'https://www.zohoapis.com.au',
  'ZOHO_LEAD_SOURCE' => 'Website',

  // Optional backup
  'GOOGLE_SHEET_WEBHOOK_URL' => '',
];
