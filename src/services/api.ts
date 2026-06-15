export async function fetchLogs() {
  try {
    const res = await fetch("/api/logs");
    if (!res.ok) throw new Error("Fetch failed");
    return res.json();
  } catch (err) {
    console.warn("API: Failed to fetch logs, using local cache", err);
    return [];
  }
}

export async function saveLog(data: any) {
  try {
    const res = await fetch("/api/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("Save failed");
    return res.json();
  } catch (err) {
    console.warn("API: Failed to save log, proceeding in volatile mode", err);
    return { success: true, volatile: true };
  }
}

export async function fetchSettings() {
  try {
    const res = await fetch("/api/settings");
    if (!res.ok) throw new Error("Fetch failed");
    return res.json();
  } catch (err) {
    console.warn("API: Failed to fetch settings, using defaults", err);
    return { 
      guardian_email: "", 
      guardian_phone: "", 
      notifications_enabled: true,
      email_alerts_enabled: true,
      whatsapp_alerts_enabled: true,
      text_alerts_enabled: true,
      phone_call_alerts_enabled: true
    };
  }
}

export async function updateSettings(data: any) {
  try {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error("Update failed");
    return res.json();
  } catch (err) {
    console.error("API: Failed to update settings", err);
    return { success: false };
  }
}
