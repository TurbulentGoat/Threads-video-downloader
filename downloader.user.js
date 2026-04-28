// ==UserScript==
// @name         Threads Video Downloader
// @namespace    https://threads.com
// @version      1.0.0
// @description  Adds a download button next to the Share icon on Threads video posts
// @author       You
// @match        https://*.threads.com/*
// @match        https://*.threads.net/*
// @match        https://www.threads.com/*
// @match        https://www.threads.net/*
// @connect      cdninstagram.com
// @connect      *
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
  "use strict";

  GM_addStyle(`
    .tvd-dl-btn {
      cursor: pointer;
      transition: opacity 0.15s;
    }
    .tvd-dl-btn:hover {
      opacity: 0.6;
    }
    .tvd-dl-btn:active {
      opacity: 0.4;
    }
    .tvd-dl-btn.tvd-saving svg {
      animation: tvd-pulse 0.8s ease-in-out infinite;
    }
    @keyframes tvd-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }
  `);

  // ── Download SVG (matches Threads icon style) ───────────────────────
  const DL_SVG = `<svg aria-label="Download" role="img" viewBox="0 0 24 24" class="x1lliihq x2lah0s x1n2onr6 x19zyb68 x16ye13r x5lhr3w x1i0azm7" style="--x-fill: currentColor; --x-height: 20px; --x-width: 20px;"><title>Download</title><path d="M12 2C12.5523 2 13 2.44772 13 3V13.5858L16.2929 10.2929C16.6834 9.90237 17.3166 9.90237 17.7071 10.2929C18.0976 10.6834 18.0976 11.3166 17.7071 11.7071L12.7071 16.7071C12.3166 17.0976 11.6834 17.0976 11.2929 16.7071L6.29289 11.7071C5.90237 11.3166 5.90237 10.6834 6.29289 10.2929C6.68342 9.90237 7.31658 9.90237 7.70711 10.2929L11 13.5858V3C11 2.44772 11.4477 2 12 2ZM4 17C4.55228 17 5 17.4477 5 18V20H19V18C19 17.4477 19.4477 17 20 17C20.5523 17 21 17.4477 21 18V20C21 21.1046 20.1046 22 19 22H5C3.89543 22 3 21.1046 3 20V18C3 17.4477 3.44772 17 4 17Z" fill="currentColor"></path></svg>`;

  // ── Intercepted CDN URLs (keyed by post element) ────────────────────
  const capturedUrls = [];

  function isCdnMp4(url) {
    if (typeof url !== "string") return false;
    return (
      (url.includes("cdninstagram.com") || url.includes("scontent")) &&
      url.includes(".mp4")
    );
  }

  // Intercept XHR
  const _xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (isCdnMp4(url) && !capturedUrls.includes(url)) {
      capturedUrls.push(url);
    }
    return _xhrOpen.apply(this, arguments);
  };

  // Intercept fetch
  const _fetch = window.fetch;
  window.fetch = function (input) {
    const url = typeof input === "string" ? input : input?.url || "";
    if (isCdnMp4(url) && !capturedUrls.includes(url)) {
      capturedUrls.push(url);
    }
    return _fetch.apply(this, arguments);
  };

  // ── Find video URL for a post container ─────────────────────────────
  function getVideoUrlForPost(postEl) {
    // Find the video element within this post
    const video = postEl.querySelector("video");
    if (!video) return "";

    const src = video.getAttribute("src") || "";
    if (isCdnMp4(src)) return src;

    for (const source of video.querySelectorAll("source")) {
      const s = source.getAttribute("src") || "";
      if (isCdnMp4(s)) return s;
    }

    if (isCdnMp4(video.currentSrc)) return video.currentSrc;

    // Blob src — try captured URLs
    if (src.startsWith("blob:") && capturedUrls.length > 0) {
      return capturedUrls[capturedUrls.length - 1];
    }

    if (src && !src.startsWith("blob:")) return src;
    return "";
  }

  // ── Download logic ──────────────────────────────────────────────────
  function getFilename(url) {
    try {
      const last = new URL(url).pathname.split("/").pop();
      if (last && last.includes(".")) return last;
    } catch {}
    return "threads_video.mp4";
  }

  function doDownload(url, btnWrapper) {
    const name = getFilename(url);
    btnWrapper.classList.add("tvd-saving");

    const reset = () => {
      setTimeout(() => btnWrapper.classList.remove("tvd-saving"), 2000);
    };

    try {
      GM_download({
        url,
        name,
        onload: reset,
        onerror: () => {
          GM_xmlhttpRequest({
            method: "GET",
            url,
            responseType: "blob",
            onload: (resp) => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(resp.response);
              a.download = name;
              document.body.appendChild(a);
              a.click();
              a.remove();
              reset();
            },
            onerror: () => {
              window.open(url, "_blank");
              reset();
            },
          });
        },
      });
    } catch {
      window.open(url, "_blank");
      reset();
    }
  }

  // ── Find the action bar and insert the button ───────────────────────
  const processedBars = new WeakSet();

  function scan() {
    // Find all Share buttons by aria-label on SVG
    const shareIcons = document.querySelectorAll('svg[aria-label="Share"]');

    shareIcons.forEach((shareSvg) => {
      // Walk up from the SVG to the action-bar button wrapper
      // Structure: div.actionBar > div(share wrapper)[role=button] > div > div > svg
      // We need to go up to the [role="button"] ancestor
      let shareBtn = shareSvg.closest('[role="button"]');
      if (!shareBtn) return;

      // The share button's parent div is the action item wrapper (div with x6s0dn4 x78zum5 xl56j7k)
      let shareItem = shareBtn.parentElement;
      if (!shareItem) return;

      // The action bar is shareItem's parent
      let actionBar = shareItem.parentElement;
      if (!actionBar) return;

      // Skip if already processed
      if (processedBars.has(actionBar)) return;

      // Check if this post has a video — walk up to find the post container
      // The post is typically many levels up; look for a video as a sibling/cousin
      let postContainer = actionBar;
      for (let i = 0; i < 15 && postContainer; i++) {
        if (postContainer.querySelector("video")) break;
        postContainer = postContainer.parentElement;
      }

      if (!postContainer || !postContainer.querySelector("video")) return;

      processedBars.add(actionBar);

      // Clone the share item structure to match styling exactly
      const dlItem = shareItem.cloneNode(true);

      // Replace the SVG inside with our download icon
      const oldSvg = dlItem.querySelector("svg");
      if (oldSvg) {
        const temp = document.createElement("div");
        temp.innerHTML = DL_SVG;
        const newSvg = temp.firstElementChild;
        oldSvg.replaceWith(newSvg);
      }

      // Clear any text/count spans
      const spans = dlItem.querySelectorAll("span");
      spans.forEach((s) => s.remove());

      // Add our class and click handler
      const dlBtn = dlItem.querySelector('[role="button"]');
      if (dlBtn) {
        dlBtn.classList.add("tvd-dl-btn");

        // Remove existing click handlers by cloning
        const freshBtn = dlBtn.cloneNode(true);
        dlBtn.replaceWith(freshBtn);

        freshBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();

          const url = getVideoUrlForPost(postContainer);
          if (!url) {
            alert("Could not find video URL. Try playing the video first, then click Download again.");
            return;
          }
          doDownload(url, freshBtn);
        });
      }

      // Insert after the share item
      actionBar.appendChild(dlItem);
      console.log("[TVD] Download button added to action bar");
    });
  }

  // ── Init ────────────────────────────────────────────────────────────
  function start() {
    const observer = new MutationObserver(() => scan());
    observer.observe(document.body, { childList: true, subtree: true });
    setInterval(scan, 2000);
    scan();
    console.log("[TVD] Threads Video Downloader active ✓");
  }

  // Wait for full load + React hydration
  if (document.readyState === "complete") {
    setTimeout(start, 3000);
  } else {
    window.addEventListener("load", () => setTimeout(start, 3000));
  }
})();
