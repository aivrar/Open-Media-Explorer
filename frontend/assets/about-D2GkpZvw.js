const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/about-credits-load-BdJ5cVBr.js","assets/scenes-BhjMQjh9.js","assets/preload-helper-Cwb9H5Wa.js","assets/shader-math-CCtUS5qX.js"])))=>i.map(i=>d[i]);
import{i as u,n as p}from"./sources-BqlTY5QH.js";import"./processor-budget-CxltLoGI.js";import{t as m}from"./preload-helper-Cwb9H5Wa.js";var g="0.2.60",l="https://github.com/aivrar/Open-Media-Explorer";function R(t){t.innerHTML=`
    <div class="about-root">
      <div class="about-page">

        <header class="about-hero">
          <h1>World Media</h1>
          <p class="about-tagline">
            Radio, live TV, podcasts, public archives, and independent media in one portable player.
          </p>
          <a class="about-project-link" href="${l}" target="_blank" rel="noopener noreferrer">
            View World Media on GitHub <span aria-hidden="true">↗</span>
          </a>
        </header>

        <section class="about-section">
          <h2>What this is</h2>
          <p>
            Explore internet radio, live TV, podcasts, public-domain films, space media,
            cultural archives, audiobooks, conference recordings, and independent streams
            from ten public sources. Search across them, save favorites, spin the Tuner,
            or let Surprise me on Now Playing choose something unexpected.
            Use the Computer tab to add folders of music and videos from your own computer.
            Import your own M3U, M3U8, PLS, XSPF, JSON or CSV channel lists or paste a direct
            stream link in Library's My Playlists, and organize Favorites by media
            type, your own order and your own categories.
          </p>
          <p>
            The app does not host content. Its local Windows runtime relays media
            to the built-in player through short-lived opaque identifiers, while
            preserving headers required by the upstream provider. Playback includes a
            ten-band EQ, finite-media downloads, and optional recording for live streams.
            If a station or video goes offline at the source, it goes offline here too.
          </p>
        </section>

        <section class="about-section">
          <h2>Where the content comes from</h2>
          <p class="about-section-intro">
            Each source below is queried live when you search or browse.
            Click the home link to visit the source directly.
          </p>
          <div class="about-sources">
            ${p.map(e=>`
              <article class="about-source" data-source="${e.id}">
                <div class="about-source-head">
                  <span class="about-source-dot" style="background:${u(e.id)}"></span>
                  <h3>${o(e.displayName)}</h3>
                </div>
                <div class="about-source-types">${o(e.types.join(" / "))} · ${o(e.capabilities.join(" · "))}</div>
                <p class="about-source-blurb">${o(e.description)}</p>
                <dl class="about-source-meta">
                  <dt>Home</dt><dd><a href="${e.homepage}" target="_blank" rel="noopener">${o(I(e.homepage))}</a></dd>
                  <dt>Rights</dt><dd>${o(e.rightsNote)}</dd>
                </dl>
              </article>
            `).join("")}
          </div>
        </section>

        <section class="about-section">
          <h2>Privacy &amp; isolation</h2>
          <ul class="about-bullets">
            <li><strong>No accounts.</strong> Nothing to sign up for. There is no remote World Media account service.</li>
            <li><strong>No telemetry.</strong> The app does not phone home. It does not collect usage data.</li>
            <li><strong>No API keys.</strong> All listed sources are accessed using public, anonymous endpoints.</li>
            <li>
              <strong>Bounded same-origin relays.</strong> Catalog metadata crosses an HTTPS-only,
              DNS-pinned allowlist boundary. Artwork, playback, EQ, HLS, DASH, downloads, and recording use
              separate opaque, expiring local identifiers so required headers can be preserved without exposing
              upstream URLs to other localhost callers. Redirects, response sizes, and dynamic hosts are validated.
            </li>
            <li>
              <strong>Local runtime.</strong> The app's Python proxy and HTTP server bind only to 127.0.0.1
              and keep the portable profile, cache, settings, favorites, and logs beside the launcher.
            </li>
          </ul>
        </section>

        <section class="about-section">
          <h2>Licenses</h2>
          <p>
            The World Media app itself is open source under the MIT license.
            Content from the listed sources retains its original license — check each
            item’s metadata for specifics. The app surfaces license info on every
            card via the source badge and the detail panel.
          </p>
          <p>
            MPEG-DASH playback uses
            <a href="https://github.com/Dash-Industry-Forum/dash.js" target="_blank" rel="noreferrer">dash.js</a>
            5.2.0, provided by the DASH Industry Forum under the
            <a href="https://github.com/Dash-Industry-Forum/dash.js/blob/v5.2.0/LICENSE.md" target="_blank" rel="noreferrer">BSD 3-Clause license</a>.
          </p>
          <p>
            HLS playback uses vendored
            <a href="https://github.com/video-dev/hls.js/tree/v1.5.13" target="_blank" rel="noreferrer">hls.js 1.5.13</a>
            under the
            <a href="https://github.com/video-dev/hls.js/blob/v1.5.13/LICENSE" target="_blank" rel="noreferrer">Apache License 2.0</a>.
            <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noreferrer">Packaged third-party notices</a>
            identify all distributed runtime components.
          </p>
          <details>
            <summary>dash.js BSD 3-Clause notice</summary>
            <p>Copyright (c) 2015, Dash Industry Forum. All rights reserved.</p>
            <p>Redistribution and use in source and binary forms, with or without
              modification, are permitted provided that the following conditions are met:</p>
            <ul>
              <li>Redistributions of source code must retain the above copyright notice,
                this list of conditions and the following disclaimer.</li>
              <li>Redistributions in binary form must reproduce the above copyright notice,
                this list of conditions and the following disclaimer in the documentation
                and/or other materials provided with the distribution.</li>
              <li>Neither the name of the Dash Industry Forum nor the names of its
                contributors may be used to endorse or promote products derived from this
                software without specific prior written permission.</li>
            </ul>
            <p>THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
              “AS IS” AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
              LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
              A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
              HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
              SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
              TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
              PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
              LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
              NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
              SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.</p>
          </details>
          <p>
            Optional recording support can use a separately downloaded
            <a href="https://ffmpeg.org/" target="_blank" rel="noreferrer">FFmpeg</a>
            GPL build supplied by
            <a href="https://github.com/FFmpeg-Builds/FFmpeg-Builds" target="_blank" rel="noreferrer">FFmpeg-Builds/FFmpeg-Builds</a>.
            World Media verifies the GitHub SHA-256 digest and retains the downloaded
            package's license material, manifest, and source link. See
            <a href="https://ffmpeg.org/legal.html" target="_blank" rel="noreferrer">FFmpeg legal information</a>.
          </p>
        </section>

        <section class="about-section" id="about-processor-use" tabindex="-1">
          <h2>Processor use</h2>
          <p>
            World Media is designed to stay light: it plays sound with little work and its
            Visualizer lowers its own picture quality when the computer cannot keep up.
            That is the <strong>Low</strong> setting, and it is the default.
            Settings &gt; Processor use lets you allow more.
          </p>
          <p>
            <strong>Low</strong> works as it always has: the Visualizer steps down when frames
            come late and does not step back up by itself, and the app does not check how busy
            the processor is. A picture drawn without a graphics card starts at Low quality.
          </p>
          <p>
            <strong>Balanced</strong> and <strong>High</strong> let the Visualizer use more of the
            processor, up to the limit you set (a share of the whole processor, all cores together;
            Balanced starts at 40%, High at 60%). While the Visualizer plays, the app checks every
            few seconds how much of the processor it and its window use. Over the limit for a few
            seconds, the picture quality steps down; with plenty of room for a while, it steps back
            up, slowly. The limit is a target the app steers by, not a hard cap: other work, such as
            playing the sound, is never held back to meet it. Without a graphics card pictures are
            drawn by the processor; at these levels they start at the quality you chose instead of Low.
            With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.
          </p>
          <p>
            At the higher levels the computer may get warmer and its fans louder, a laptop's battery
            may last less, and other programs may slow down. If the computer is overloaded the sound
            can stutter, and the picture's quality may drop again by itself when the limit is reached.
            The flash and brightness safety limits of the Visualizer are the same at every level.
          </p>
          ${f()}
          <p>
            To go back, choose <strong>Low</strong> in Settings &gt; Processor use. It takes effect
            at once.
          </p>
        </section>

        <div data-about-credits-slot></div>

        <section class="about-section">
          <h2>Version</h2>
          <p class="about-version">
            World Media v${g}<br>
            Windows-native desktop build.<br>
            <a href="${l}/releases" target="_blank" rel="noopener noreferrer">Release history and downloads</a><br>
            <span class="about-build-line">Runtime: bundled Python + localhost HTTP server + WebView2 shell.</span>
          </p>
          <p class="about-updates-note">
            Check for updates often — new features, stream fixes, and polish arrive regularly.
            Open <strong>Settings &gt; Updates</strong> and click <strong>Check for updates</strong>,
            or visit <a href="${l}/releases" target="_blank" rel="noopener noreferrer">GitHub Releases</a>.
          </p>
        </section>

      </div>
    </div>
  `,E(t)}var b=Object.freeze(["At Balanced and High the Visualizer can also draw a Very high picture quality on large screens such as 2560 x 1440 (the heaviest scenes stay at High). At High, three of the simulations also start at a larger size at High quality.","No level shows more effects or overlays at once. It stays at three of each, because only combinations of up to three have been checked for flashes and brightness, and each one added multiplies the ways they can brighten together."]);function f(t=!0){return t?b.map(e=>`<p data-about-processor-extras>${o(e)}</p>`).join(""):""}var y="The Visualizer credits could not be loaded. They are also in the ",T="packaged third-party notices";function E(t,{load:e=()=>m(()=>import("./about-credits-load-BdJ5cVBr.js"),__vite__mapDeps([0,1,2,3])),doc:s=typeof document>"u"?null:document}={}){const a=t.querySelector("[data-about-credits-slot]");return!a||!s?Promise.resolve():Promise.resolve().then(e).then(({visualizerCredits:n})=>{a.isConnected&&a.replaceWith(n(s))}).catch(n=>{console.error("about: visualizer credits:",n);const i=s.createElement("section");i.className="about-section",i.setAttribute("data-about-credits-failed","");const d=s.createElement("p"),c=s.createElement("span");c.textContent=y;const r=s.createElement("a");r.setAttribute("href","/THIRD_PARTY_NOTICES.txt"),r.setAttribute("target","_blank"),r.setAttribute("rel","noreferrer"),r.textContent=T;const h=s.createElement("span");h.textContent=".",d.append(c,r,h),i.append(d),a.replaceChildren(i)})}function o(t){return String(t).replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e])}function I(t){return String(t).replace(/^https?:\/\//,"")}export{y as CREDITS_FAILED_TEXT,T as NOTICES_LINK_TEXT,b as PROCESSOR_EXTRAS_TEXT,f as processorExtrasParagraph,R as renderAbout,E as showVisualizerCredits};
