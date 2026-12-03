type ZohoTokenResponse = {
  access_token?: string;
  api_domain?: string;
  error?: string;
};

export type RepairLeadInput = {
  brand: string;
  model: string;
  issue: string;
  description?: string;
  name: string;
  email: string;
  phone: string;
};

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "Website Lead" };
  if (parts.length === 1) return { firstName: "", lastName: parts[0] };
  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts[parts.length - 1],
  };
}

export async function getZohoAccessToken(): Promise<{
  accessToken: string;
  apiDomain: string;
}> {
  const clientId = process.env.ZOHO_CLIENT_ID;
  const clientSecret = process.env.ZOHO_CLIENT_SECRET;
  const refreshToken = process.env.ZOHO_REFRESH_TOKEN;
  const accountsUrl =
    process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com.au";
  const apiDomain =
    process.env.ZOHO_API_DOMAIN || "https://www.zohoapis.com.au";

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Zoho credentials are not configured");
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });

  const res = await fetch(`${accountsUrl}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });

  const data = (await res.json()) as ZohoTokenResponse;
  if (!res.ok || !data.access_token) {
    throw new Error(data.error || "Failed to refresh Zoho access token");
  }

  return {
    accessToken: data.access_token,
    apiDomain: data.api_domain || apiDomain,
  };
}

export async function createZohoLead(input: RepairLeadInput) {
  const { accessToken, apiDomain } = await getZohoAccessToken();
  const { firstName, lastName } = splitName(input.name);
  const makeModel = [input.brand, input.model]
    .map((v) => v.trim())
    .filter(Boolean)
    .join(" - ");

  const leadSource = process.env.ZOHO_LEAD_SOURCE || "Website";

  const issue = input.issue.trim();
  const details = input.description?.trim() || "";

  const lead: Record<string, string> = {
    Last_Name: lastName,
    Email: input.email.trim(),
    Phone: input.phone.trim(),
    Lead_Source: leadSource,
    What_is_the_make_model_of_your_phone: makeModel,
    Problem_Details: issue,
    Problem_Description: details || `${issue} — ${makeModel}`,
  };

  if (firstName) {
    lead.First_Name = firstName;
  }

  const res = await fetch(`${apiDomain}/crm/v2/Leads`, {
    method: "POST",
    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ data: [lead] }),
    cache: "no-store",
  });

  const payload = await res.json();
  const first = payload?.data?.[0];

  if (!res.ok || first?.status !== "success") {
    const message =
      first?.message ||
      first?.details?.api_name ||
      payload?.message ||
      "Failed to create Zoho lead";
    throw new Error(typeof message === "string" ? message : "Zoho lead create failed");
  }

  return {
    id: first.details?.id as string | undefined,
    raw: payload,
  };
}
