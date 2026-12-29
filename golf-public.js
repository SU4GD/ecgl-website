/**
 * ECGL PUBLIC GOLF REPORTS
 * Shows the golf reports marked  public: true  in members/golf.js on the public website:
 *  - the home page strip (latest two), inside <div id="fairwayNews">
 *  - the full reports page golf-news.html, inside <div id="fairwayReports">
 * Nothing to edit here: add or change reports in members/golf.js only.
 */
(function(){
  var data = window.ECGL_GOLF || {};
  var list = (data.results || []).filter(function(r){ return r && r.title && r.public; })
    .sort(function(a,b){ return (a.date||'') < (b.date||'') ? 1 : -1; });

  function esc(t){ return String(t==null?'':t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  // Photo paths in golf.js are written from the members folder, so adjust them for public pages
  function src(p){ p = typeof p==='string' ? p : (p && p.src) || ''; return p.indexOf('../')===0 ? p.slice(3) : 'members/' + p; }
  function alt(p){ return typeof p==='string' ? '' : (p.alt || ''); }
  function nice(d){ if(!d) return ''; var x=new Date(d+'T12:00:00'); return x.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'}); }
  function slug(r){ return ((r.date||'')+'-'+r.title).toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
  function paras(r){ return (r.report||[]).map(function(t){ return String(t).replace(/\s{2,}/g,' '); }); }
  // Opening lines for the home page card: whole sentences up to about 200 characters
  function teaser(r){
    var all = paras(r).join(' '), out = '', bits = all.match(/[^.!?]+[.!?]+['")\]]*\s*/g) || [all];
    for (var i=0;i<bits.length;i++){ if (out && (out+bits[i]).length > 200) break; out += bits[i]; }
    if (out.length > 260) out = out.slice(0,240).replace(/\s+\S*$/,'') + '…';
    return out.trim();
  }

  var strip = document.getElementById('fairwayNews');
  if (strip){
    var latest = list.slice(0,2);
    if (!latest.length){ var wrap = document.getElementById('fairwayNewsWrap'); if (wrap) wrap.hidden = true; }
    else strip.innerHTML = latest.map(function(r){
      var p = (r.photos||[])[0], link = 'golf-news.html#' + slug(r);
      return '<article class="news-card">' +
        (p ? '<a class="news-photo" href="'+link+'" tabindex="-1" aria-hidden="true"><img src="'+esc(src(p))+'" alt="" loading="lazy" style="object-position:'+esc(p.cardFocus||'center 25%')+'"></a>' : '') +
        '<div class="news-body"><p class="fixture-tag">'+esc(nice(r.date))+(r.venue?' &nbsp;·&nbsp; '+esc(r.venue):'')+'</p>' +
        '<h3><a href="'+link+'">'+esc(r.title)+'</a></h3><p>'+esc(teaser(r))+'</p>' +
        '<a class="textlink" href="'+link+'">Read the full report</a></div></article>';
    }).join('');
  }

  var page = document.getElementById('fairwayReports');
  if (page){
    if (!list.length){ page.innerHTML = '<p class="empty">New reports will appear here after our next event.</p>'; return; }
    page.innerHTML = list.map(function(r){
      var ph = r.photos||[], main = ph[0], rest = ph.slice(1), n = rest.length;
      return '<article class="report" id="'+slug(r)+'">' +
        '<header class="report-head"><p class="fixture-tag">'+esc(nice(r.date))+(r.venue?' &nbsp;·&nbsp; '+esc(r.venue):'')+'</p><h2>'+esc(r.title)+'</h2></header>' +
        (main ? '<figure class="report-main"><img src="'+esc(src(main))+'" alt="'+esc(alt(main))+'" loading="lazy"></figure>' : '') +
        '<div class="report-text">' + paras(r).map(function(t){ return '<p>'+esc(t)+'</p>'; }).join('') +
        (r.author ? '<p class="byline">Report by '+esc(r.author)+'</p>' : '') + '</div>' +
        (n ? '<div class="report-gallery" style="--cols:'+(n===4?2:Math.min(3,n))+'">' + rest.map(function(p){
          return '<img src="'+esc(src(p))+'" alt="'+esc(alt(p))+'" loading="lazy" style="object-position:'+esc(p.focus||'center 12%')+'">'; }).join('') + '</div>' : '') +
        '</article>';
    }).join('');
    // If the page was opened from a home page link, scroll to that report once it exists
    if (location.hash){ var t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
  }
})();
