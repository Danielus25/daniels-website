const API='https://kwvbfqqeubisunidtckx.supabase.co/functions/v1/bonus-hunt/obs-snapshot';
const type=document.body.dataset.type,root=document.getElementById('content'),statusEl=document.getElementById('status');
const money=v=>'$'+Number(v||0).toFixed(2),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function stats(items){return '<div class="stats">'+items.map(([a,b])=>'<div class="stat"><small>'+esc(a)+'</small><strong>'+esc(b)+'</strong></div>').join('')+'</div>'}
function tiles(items,empty){return items.length?'<div class="list">'+items.join('')+'</div>':'<p class="empty">'+esc(empty)+'</p>'}
function tile(title,detail){return '<div class="tile"><strong>'+esc(title)+'</strong><span>'+esc(detail)+'</span></div>'}
function playerLabel(slot,players){const m=String(slot||'').match(/^Player (\d+)$/);if(!m)return String(slot||'TBD');const p=players[Number(m[1])-1];return p?'@'+(typeof p==='string'?p:p.name||'Player')+(p&&p.game?' · '+p.game:''):'Player '+m[1]+' · Waiting'}
function renderTournament(d){
 const players=d.players||[],rounds=d.rounds||[],active=d.activeMatch;
 let out=stats([['ENTRIES',players.length+' / '+(d.limit||8)],['STATUS',d.open?'ENTRIES OPEN':'ENTRIES CLOSED']]);
 if(active&&Number.isInteger(Number(active.round))&&Number.isInteger(Number(active.match))){
  const ri=Number(active.round),mi=Number(active.match),match=rounds[ri]?.[mi];
  if(match){
   const resolve=name=>{
    const m=String(name||'').match(/^Player (\\d+)$/);
    if(!m)return String(name||'TBD');
    const p=players[Number(m[1])-1];
    return p?'@'+(typeof p==='string'?p:p.name||'Player')+(p&&p.game?' · '+p.game:''):'Player '+m[1];
   };
   const playerDetails=(name,key)=>{
    const m=String(name||'').match(/^Player (\\d+)$/),p=m?players[Number(m[1])-1]:players.find(x=>String(x?.name||x).toLowerCase()===String(name||'').toLowerCase());
    if(!p||typeof p!=='object')return '';
    const buy=Number(p.buyIn||0),raw=match.payouts?.[key]??match.payouts?.[key==='a'?'0':'1'],hasPayout=raw!==undefined&&String(raw).trim()!=='',paid=hasPayout?Number(raw):null;
    return [(p.slotType||'').toUpperCase(),buy>0?'BUY-IN '+money(buy):'BUY-IN —',hasPayout?'PAYOUT '+money(paid):'PAYOUT WAITING',hasPayout&&buy>0?'X '+(paid/buy).toFixed(2)+'x':''].filter(Boolean).join(' · ');
   };
   out+='<div class="current-match"><h3>ROUND '+(ri+1)+' · MATCH '+(mi+1)+'</h3><div class="current-player"><strong>'+esc(resolve(match.a))+'</strong><small>'+esc(playerDetails(match.a,'a'))+'</small></div><div class="current-versus">VS</div><div class="current-player"><strong>'+esc(resolve(match.b))+'</strong><small>'+esc(playerDetails(match.b,'b'))+'</small></div>'+(match.winner?'<div class="current-match-winner">🏆 WINNER: '+esc(resolve(match.winner))+'</div>':'')+'</div>';
  }else out+='<p class="empty">Waiting for the current match to be set.</p>';
 }else{
  out+='<p class="empty">No current match is active. Start the next match from Daniel’s Tournament page.</p>';
 }
 root.innerHTML=out;
}
function payoutHighlights(entries){
 const paid=(entries||[]).filter(x=>x.opened&&Number(x.payout||0)>0).slice().sort((a,b)=>Number(b.payout||0)-Number(a.payout||0));
 const details=x=>'@'+x.viewer+' · Spin '+money(x.spinCost)+' · Payout '+money(x.payout)+' · Multiplier '+(Number(x.spinCost)>0?(Number(x.payout||0)/Number(x.spinCost)).toFixed(2)+'x':'—');
 return tiles(paid.length?[tile('🏆 TOP-PAYING SLOT · '+paid[0].game,details(paid[0])),tile('📉 LOWEST-PAYING SLOT · '+paid[paid.length-1].game,details(paid[paid.length-1]))]:[],'Top and lowest paying slots appear after payouts are saved.');
}
function renderBonus(d){
 const h=d.hunt,e=d.entries||[],paid=e.filter(x=>x.opened),total=paid.reduce((n,x)=>n+Number(x.payout||0),0),balanceHunt=h||(d.past||[])[0]||null;
 const start=balanceHunt?.startingBalance??balanceHunt?.starting_balance,end=balanceHunt?.finalBalance??balanceHunt?.final_balance;
 let out=stats([['HUNT',h?.name||balanceHunt?.name||'NO ACTIVE HUNT'],['START BALANCE',start!==undefined&&start!==null?money(start):'—'],['ENDING BALANCE',end!==undefined&&end!==null?money(end):(h?'NOT ENDED':'—')],['BONUSES',e.length],['TOTAL PAYOUT',money(total)],['SLOT CALLS',d.queueOn?'ON':'OFF']]);
 if(h)out+='<div class="tile"><strong>'+esc(h.name||'Bonus Hunt')+'</strong><span>Started '+esc(new Date(h.startedAt).toLocaleString())+'</span></div>';
 out+=payoutHighlights(e);
 out+=tiles(e.map((x,i)=>tile((i+1)+'. '+x.game,'@'+x.viewer+' · '+x.type+' · Spin '+money(x.spinCost)+' · '+(x.opened?'Payout '+money(x.payout):'WAITING FOR PAYOUT'))),'No bonuses added yet.');
 out+=tiles((d.queue||[]).map((x,i)=>tile('QUEUE #'+(i+1)+' · @'+x.viewer,x.game)),'Bonus Hunt queue is empty.');
 root.innerHTML=out;
}
function renderCozies(d){
 const e=d.entries||[],paid=e.filter(x=>x.opened),total=paid.reduce((n,x)=>n+Number(x.payout||0),0);
 let out=stats([['START BALANCE',money(d.startingBalance)],['BONUSES',e.length],['TOTAL PAYOUT',money(total)],['SLOT CALLS',d.queueOn?'ON':'OFF']]);
 out+=payoutHighlights(e);
 out+=tiles(e.map((x,i)=>tile((i+1)+'. '+x.game,'@'+x.viewer+' · '+x.type+' · Spin '+money(x.spinCost)+' · '+(x.opened?'Payout '+money(x.payout):'WAITING FOR PAYOUT'))),'No Cozies bonuses added yet.');
 out+=tiles((d.queue||[]).map((x,i)=>tile('QUEUE #'+(i+1)+' · @'+x.viewer,x.game)),'Cozies queue is empty.');
 root.innerHTML=out;
}
let wheelSeenSpin='';
let wheelRotations={names:0,games:0};
let wheelPopupTimer=null;
let wheelPopupHideTimer=null;
let wheelPopupVisible=false;
let wheelPopupData=null;
let wheelRenderKey='';
function wheelMarkup(items,label,key,lastValue,shouldSpin){
 const colors=['#1686c4','#29baff','#477e9d','#ff7628','#d96832','#f7a15d','#237cae','#e58a4b'];
 const step=items.length?360/items.length:360;
 const segments=items.map((item,i)=>colors[i%colors.length]+' '+(i*step)+'deg '+((i+1)*step)+'deg').join(',');
 const startRotation=wheelRotations[key]||0; let endRotation=startRotation;
 const targetIndex=items.findIndex(x=>String(x)===String(lastValue));
 if(shouldSpin&&targetIndex>=0){const target=((360-((targetIndex+.5)*step))%360+360)%360;const currentMod=((startRotation%360)+360)%360;endRotation=startRotation+(6+Math.floor(Math.random()*3))*360+(target-currentMod+360)%360;wheelRotations[key]=endRotation;}
 const labels=items.map((item,i)=>{const angle=(i+.5)*step-90,rad=angle*Math.PI/180;const x=50+34*Math.cos(rad),y=50+34*Math.sin(rad);return '<span class="obs-wheel-label" style="left:'+x+'%;top:'+y+'%">'+esc(item)+'</span>';}).join('');
 return '<article class="wheel-card"><h2>'+label+'</h2><div class="obs-wheel-wrap"><div class="obs-wheel" data-wheel-target="'+endRotation+'" style="background:'+(items.length?'conic-gradient('+segments+')':'conic-gradient(#182b3f,#243e56,#182b3f)')+';transform:rotate('+startRotation+'deg)">'+labels+'<span class="obs-wheel-count">'+items.length+'</span></div><i class="obs-wheel-pointer"></i></div><div class="obs-wheel-list">'+(items.length?items.map(x=>'<span>'+esc(x)+'</span>').join(''):'<em>No entries yet</em>')+'</div></article>';
}
function showWheelWinner(last){
 const popup=document.getElementById('wheel-winner-popup');
 if(!popup)return;
 const name=last?.name?'@'+last.name:'';
 const game=last?.game||'';
 popup.innerHTML='<div class="wheel-winner-card"><div class="wheel-winner-kicker">🏆 THE WINNER IS 🏆</div><strong>'+esc(name||game||'Winner')+'</strong>'+(name&&game?'<div class="wheel-winner-game">🎮 '+esc(game)+'</div>':'')+'<div class="wheel-winner-confetti">🎉  CONGRATULATIONS!  🎉</div></div>';
 popup.classList.add('show');
}
function renderWheel(d){
 const names=d.names||[],games=d.games||[],last=d.lastSpin||null;
 const spinKey=last?.at?String(last.at)+'|'+String(last.kind||'')+'|'+String(last.name||'')+'|'+String(last.game||''):'';
 const shouldSpin=!!spinKey&&spinKey!==wheelSeenSpin;
 const renderKey=JSON.stringify([names,games,spinKey]);
 if(renderKey===wheelRenderKey)return;
 wheelRenderKey=renderKey;
 const out='<div class="obs-wheel-pair">'+
  wheelMarkup(names,'🎡 NAMES','names',last?.name,shouldSpin&&!!last?.name)+
  wheelMarkup(games,'🎰 GAMES','games',last?.game,shouldSpin&&!!last?.game)+'</div>';
 root.innerHTML=out+'<div id="wheel-winner-popup" class="wheel-winner-popup"></div>';
 if(shouldSpin){requestAnimationFrame(()=>requestAnimationFrame(()=>{root.querySelectorAll('.obs-wheel[data-wheel-target]').forEach(el=>{el.style.transform='rotate('+el.dataset.wheelTarget+'deg)';});}));}
 if(wheelPopupVisible&&wheelPopupData)showWheelWinner(wheelPopupData);
 if(shouldSpin){
  wheelPopupVisible=false;
  wheelPopupData=last;
  wheelSeenSpin=spinKey;
  if(wheelPopupTimer)clearTimeout(wheelPopupTimer);
  if(wheelPopupHideTimer)clearTimeout(wheelPopupHideTimer);
  wheelPopupTimer=setTimeout(()=>{
   wheelPopupVisible=true;
   showWheelWinner(last);
   wheelPopupHideTimer=setTimeout(()=>{
    wheelPopupVisible=false;
    const popup=document.getElementById('wheel-winner-popup');
    if(popup)popup.classList.remove('show');
   },5000);
  },4450);
 }
}
function renderGiveaway(d){
 const entries=d.entries||[],winners=d.winners||[];
 let out=stats([['STATUS',d.open?'ENTRIES OPEN':'ENTRIES PAUSED'],['KEYWORD',d.keyword?'!'+d.keyword:'—'],['ENTRIES',entries.length],['LATEST WINNER',d.winner?'@'+d.winner:'—']]);
 out+=tiles(entries.map((x,i)=>tile((i+1)+'. @'+x.name,x.subscriber?'SUBSCRIBER ENTRY':'ENTRY')),'No giveaway entries yet.');
 out+=tiles(winners.map((x,i)=>tile('🏆 '+(x.winner_number||i+1)+'. @'+x.name,(String(x.claim_status||'winner').toUpperCase())+(x.date?' · '+new Date(x.date).toLocaleString():''))),'No winners drawn yet.');
 root.innerHTML=out;
}
async function refresh(){
 try{
  const r=await fetch(API+'?t='+Date.now(),{cache:'no-store'});
  if(!r.ok)throw new Error('Snapshot unavailable');
  const j=await r.json(),snap=j.snapshot||{},data=snap[type]||{};
  if(type==='tournament')renderTournament(data);
  else if(type==='bonus_hunt')renderBonus(data);
  else if(type==='cozies')renderCozies(data);
  else if(type==='wheel')renderWheel(data);
  else renderGiveaway(data);
  statusEl.textContent='LIVE · '+(snap.updated_at?new Date(snap.updated_at).toLocaleTimeString():'WAITING FOR FIRST SYNC');
 }catch(e){statusEl.textContent='RECONNECTING';root.innerHTML='<p class="empty">Waiting for Daniel’s manager page to sync live data. Keep the manager signed in and open.</p>';}
}
refresh();setInterval(refresh,2500);
