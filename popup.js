// TubeVault — popup script
// On open: if the active tab is a YouTube watch page, ask the background
// service worker to save it. Then render the last 5 saved videos.

const listEl = document.getElementById("video-list");
const statusEl = document.getElementById("status");
const openSupabaseLink = document.getElementById("open-supabase");

if (typeof SUPABASE_URL === "string" && SUPABASE_URL.startsWith("http")) {
  openSupabaseLink.href = SUPABASE_URL;
}

// ---------- Helpers ----------
function showStatus(message, kind = "info") {
  statusEl.textContent = message;
  statusEl.className = `tv-status tv-status--${kind}`;
}

function clearStatus() {
  statusEl.className = "tv-status hidden";
  statusEl.textContent = "";
}

function truncate(str, n = 60) {
  if (!str) return "";
  return str.length > n ? str.slice(0, n - 1) + "…" : str;
}

function timeAgo(dateString) {
  const then = new Date(dateString).getTime();
  const now = Date.now();
  const diff = Math.max(0, Math.floor((now - then) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 2592000) return `${Math.floor(diff / 86400)}d ago`;
  if (diff < 31536000) return `${Math.floor(diff / 2592000)}mo ago`;
  return `${Math.floor(diff / 31536000)}y ago`;
}

// ---------- Save current tab ----------
async function saveCurrentTabIfYouTube() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.startsWith("https://www.youtube.com/watch?v=")) {
      return;
    }
    showStatus("Saving…", "info");
    const result = await chrome.runtime.sendMessage({
      type: "TUBEVAULT_SAVE_ACTIVE_TAB",
    });
    if (!result) return;
    if (result.ok && result.duplicate) {
      showStatus("Already in your vault", "warn");
    } else if (result.ok) {
      showStatus("Saved to vault ✓", "success");
    } else {
      showStatus("Couldn't save this video", "error");
    }
    setTimeout(clearStatus, 2200);
  } catch (err) {
    console.error("[TubeVault] popup save error:", err);
  }
}

// ---------- Fetch & render last 5 ----------
async function fetchRecentVideos() {
  const endpoint = `${SUPABASE_URL}/rest/v1/videos?order=saved_at.desc&limit=5`;
  const res = await fetch(endpoint, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
  });
  if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
  return res.json();
}

function renderVideos(videos) {
  listEl.innerHTML = "";

  if (!videos || videos.length === 0) {
    const empty = document.createElement("div");
    empty.className = "tv-empty";
    empty.textContent = "No videos saved yet. Browse YouTube and click the icon!";
    listEl.appendChild(empty);
    return;
  }

  for (const v of videos) {
    const card = document.createElement("div");
    card.className = "tv-card";
    card.title = v.title || v.url;

    const img = document.createElement("img");
    img.className = "tv-thumb";
    img.src = v.thumbnail || "";
    img.alt = "";
    img.loading = "lazy";

    const meta = document.createElement("div");
    meta.className = "tv-meta";

    const title = document.createElement("div");
    title.className = "tv-title";
    title.textContent = truncate(v.title || v.url, 50);

    const time = document.createElement("div");
    time.className = "tv-time";
    time.textContent = v.saved_at ? timeAgo(v.saved_at) : "";

    meta.appendChild(title);
    meta.appendChild(time);
    card.appendChild(img);
    card.appendChild(meta);

    card.addEventListener("click", () => {
      chrome.tabs.create({ url: v.url });
    });

    listEl.appendChild(card);
  }
}

async function loadAndRender() {
  try {
    const videos = await fetchRecentVideos();
    renderVideos(videos);
  } catch (err) {
    console.error("[TubeVault] load error:", err);
    listEl.innerHTML = `<div class="tv-error">Couldn't load your vault.<br><small>${String(
      err
    )}</small></div>`;
  }
}

// ---------- Boot ----------
document.addEventListener("DOMContentLoaded", async () => {
  await saveCurrentTabIfYouTube();
  // Small delay so the freshly inserted row is visible in the next query.
  setTimeout(loadAndRender, 350);
});
