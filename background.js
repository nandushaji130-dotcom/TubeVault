// TubeVault — background service worker
// Provides badge feedback helpers and a shared save routine usable by popup.js
// via chrome.runtime messaging. The popup is the primary UI/trigger in v0.2,
// but this worker handles badge updates and centralizes the Supabase write.

importScripts("config.js");

// ---------- Badge helpers ----------
function setBadge(text, color, durationMs = 2000) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  if (durationMs > 0) {
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), durationMs);
  }
}

// ---------- YouTube helpers ----------
function extractVideoId(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtube.com") && u.pathname === "/watch") {
      return u.searchParams.get("v");
    }
    if (u.hostname === "youtu.be") {
      return u.pathname.slice(1);
    }
  } catch (e) {
    /* noop */
  }
  return null;
}

function thumbnailFor(videoId) {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

// ---------- Supabase ----------
async function supabaseHeaders() {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
  };
}

async function findExisting(url) {
  const endpoint = `${SUPABASE_URL}/rest/v1/videos?url=eq.${encodeURIComponent(
    url
  )}&select=id&limit=1`;
  const res = await fetch(endpoint, { headers: await supabaseHeaders() });
  if (!res.ok) throw new Error(`Lookup failed: ${res.status}`);
  const rows = await res.json();
  return rows.length > 0;
}

async function insertVideo({ url, title, thumbnail }) {
  const endpoint = `${SUPABASE_URL}/rest/v1/videos`;
  const headers = {
    ...(await supabaseHeaders()),
    Prefer: "return=minimal",
  };
  const body = JSON.stringify({
    url,
    title,
    thumbnail,
    saved_at: new Date().toISOString(),
  });
  const res = await fetch(endpoint, { method: "POST", headers, body });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Insert failed: ${res.status} ${txt}`);
  }
}

// ---------- Save routine ----------
// Saves the currently active tab if it's a YouTube watch page.
async function saveActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.startsWith("https://www.youtube.com/watch?v=")) {
    setBadge("ERR", "#cc0000");
    return { ok: false, reason: "not_youtube" };
  }

  const videoId = extractVideoId(tab.url);
  if (!videoId) {
    setBadge("ERR", "#cc0000");
    return { ok: false, reason: "no_video_id" };
  }

  // Pull title from the page (more reliable than tab.title trimming)
  let title = tab.title || "";
  try {
    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => document.title.replace(/ - YouTube$/, ""),
    });
    if (result) title = result;
  } catch (e) {
    /* fall back to tab.title */
  }

  const payload = {
    url: tab.url,
    title,
    thumbnail: thumbnailFor(videoId),
  };

  try {
    if (await findExisting(tab.url)) {
      setBadge("DUP", "#e69500");
      return { ok: true, duplicate: true, video: payload };
    }
    await insertVideo(payload);
    setBadge("\u2713", "#00aa44");
    return { ok: true, duplicate: false, video: payload };
  } catch (err) {
    console.error("[TubeVault] save failed:", err);
    setBadge("ERR", "#cc0000");
    return { ok: false, reason: "supabase_error", error: String(err) };
  }
}

// ---------- Message bridge for popup ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "TUBEVAULT_SAVE_ACTIVE_TAB") {
    saveActiveTab().then(sendResponse);
    return true; // async response
  }
});
