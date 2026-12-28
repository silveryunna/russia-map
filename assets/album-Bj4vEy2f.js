import{t as e}from"./sw-register-bfZPRh8t.js";import{t}from"./icp-footer-Crs5Jn1v.js";import{t as n}from"./app-nav-C9IfL7-K.js";var r=document.getElementById(`album-app`),i=e=>String(e??``).replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e]),a=[],o=-1;function s(){if(!a.length){r.innerHTML=`
      <div class="album-empty">
        <p>📷 相册还是空的</p>
        <p class="ae-tip">相册功能正在升级，即将支持网页直接上传与 NAS 照片库导入。</p>
      </div>`;return}r.innerHTML=`
    <div class="album-grid">
      ${a.map((e,t)=>`
        <figure class="photo-card" data-idx="${t}">
          <img src="./photos/${encodeURIComponent(e.src)}" alt="${i(e.title||e.src)}" loading="lazy" onerror="this.closest('figure').classList.add('ph-broken')">
          <figcaption>
            ${e.title?`<div class="pc-title">${i(e.title)}</div>`:``}
            <div class="pc-sub">${[e.place,e.date].filter(Boolean).map(i).join(` · `)}</div>
          </figcaption>
        </figure>`).join(``)}
    </div>
    ${o>=0?c():``}`}function c(){let e=a[o];return`
    <div class="viewer" data-viewer>
      <button class="vw-close" data-close>✕</button>
      <button class="vw-prev" data-prev ${o===0?`disabled`:``}>‹</button>
      <img class="vw-img" src="./photos/${encodeURIComponent(e.src)}" alt="${i(e.title||``)}" onerror="this.style.display='none'">
      <button class="vw-next" data-next ${o===a.length-1?`disabled`:``}>›</button>
      <div class="vw-cap">${i(e.title||``)}${e.place||e.date?`<span>${[e.place,e.date].filter(Boolean).map(i).join(` · `)}</span>`:``}</div>
      <div class="vw-count">${o+1} / ${a.length}</div>
    </div>`}function l(e){o=e,s(),document.body.style.overflow=`hidden`}function u(){o=-1,s(),document.body.style.overflow=``}function d(e){let t=o+e;t<0||t>=a.length||l(t)}r.addEventListener(`click`,e=>{if(e.target.closest(`[data-close]`))return u();if(e.target.closest(`[data-prev]`))return d(-1);if(e.target.closest(`[data-next]`))return d(1);if(e.target.closest(`[data-viewer]`))return u();let t=e.target.closest(`.photo-card[data-idx]`);t&&l(Number(t.dataset.idx))}),document.addEventListener(`keydown`,e=>{o<0||(e.key===`Escape`&&u(),e.key===`ArrowLeft`&&d(-1),e.key===`ArrowRight`&&d(1))});async function f(){a=[],a.sort((e,t)=>String(t.date||`9999`).localeCompare(String(e.date||`9999`))),s()}f().catch(e=>{console.error(e),r.textContent=`⚠️ 加载失败，请刷新重试`}),n(),e(),t();