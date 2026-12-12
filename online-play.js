(()=>{
  const $=id=>document.getElementById(id),ROOM_PREFIX='sakuradm1-',VERSION=1,TURN_MS=45000,RECOVER_MS=120000;
  const state={role:null,peer:null,conn:null,code:'',token:'',seat:-1,name:'',max:2,wt:7,seats:[],started:false,session:'',pending:null,prompt:null,disconnectTimers:new Map()};
  const cleanName=x=>String(x||'玩家').replace(/[<>\u0000-\u001f]/g,'').trim().slice(0,16)||'玩家';
  const randomId=()=>crypto.randomUUID?crypto.randomUUID():`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,14)}`;
  const randomCode=()=>{const c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<4;i++)s+=c[Math.floor(Math.random()*c.length)];return s};
  const showStatus=(text,bad=false)=>{const e=$('onlineStatus');e.textContent=String(text).slice(0,220);e.classList.toggle('bad',bad)};
  const setEntry=visible=>{$('onlineEntry').hidden=!visible;$('onlineRoom').hidden=visible};
  const cloudError=err=>{
    const type=err&&err.type||'';
    if(type==='peer-unavailable')return'找不到這個房間，請確認四碼房號與房主連線狀態。';
    if(type==='unavailable-id')return'房號目前已被使用，請重新建立房間取得新房號。';
    if(type==='browser-incompatible')return'此瀏覽器不支援 WebRTC，請改用最新版 Safari、Chrome 或 Edge。';
    if(type==='network'||type==='server-error'||type==='socket-error'||type==='socket-closed')return'無法連上 PeerJS 公用配對服務（443）。網路或防火牆可能限制連線，請重試或更換網路。';
    if(type==='webrtc')return'配對成功，但點對點連線受 NAT／防火牆限制。請重試或改用其他網路。';
    return`連線失敗${type?`（${type}）`:''}，請檢查網路後重試。`;
  };
  const secureReady=()=>{
    if(!window.isSecureContext){showStatus('線上對戰需在 HTTPS 網站或 localhost 開啟；直接開啟本機 HTML 無法建立 WebRTC。',true);return false}
    if(typeof window.Peer!=='function'){showStatus(window.__peerjsCdnFailed?'PeerJS CDN 載入失敗，請檢查網路後按重試。':'PeerJS 尚未載入，請稍候再按一次。',true);return false}
    return true;
  };
  const envelope=(type,extra={})=>({v:VERSION,room:state.code,type,...extra});
  const send=(conn,type,extra={})=>{try{if(conn&&conn.open)conn.send(envelope(type,extra));return true}catch{return false}};
  const baseValid=data=>{
    if(!data||typeof data!=='object'||Array.isArray(data)||data.v!==VERSION||data.room!==state.code||typeof data.type!=='string')return false;
    try{return JSON.stringify(data).length<=16000}catch{return false}
  };
  const validName=x=>typeof x==='string'&&x.length<=16&&cleanName(x)===x;
  const validPlayerList=x=>Array.isArray(x)&&x.length>=1&&x.length<=4&&x.every((p,i)=>p&&typeof p.i==='number'&&p.i===i&&validName(p.name)&&typeof p.connected==='boolean');
  const sendToSeat=(index,type,extra={})=>{const p=state.seats[index];return p&&p.conn?send(p.conn,type,extra):false};
  const renderRoom=()=>{
    const host=state.role==='host',root=$('onlineRoom');root.replaceChildren();setEntry(false);
    const add=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;root.append(e);return e};
    const head=add('div',undefined,'online-room-head');const code=add('span',`房號：${state.code}`,'online-code');head.append(code);
    const copy=document.createElement('button');copy.type='button';copy.textContent='分享房號';copy.addEventListener('click',async()=>{const url=new URL(location.href);url.searchParams.set('room',state.code);try{if(navigator.share)await navigator.share({title:'櫻花密令線上對戰',url:url.href});else if(navigator.clipboard){await navigator.clipboard.writeText(url.href);showStatus('房間連結已複製。')}else{prompt('分享房間連結',url.href)}}catch{}});head.append(copy);
    if(host){
      const config=add('div',undefined,'online-config');
      const nLabel=document.createElement('label');nLabel.append(document.createTextNode('人數 '));const n=document.createElement('select');n.id='hostMax';for(let i=2;i<=4;i++){const o=document.createElement('option');o.value=String(i);o.textContent=`${i} 人`;n.append(o)}n.value=String(state.max);n.addEventListener('change',()=>{state.max=+n.value;renderRoom();broadcastLobby()});nLabel.append(n);config.append(nLabel);
      const wLabel=document.createElement('label');wLabel.append(document.createTextNode('獲勝信物 '));const w=document.createElement('input');w.id='hostWt';w.type='number';w.min='1';w.max='10';w.value=String(state.wt);w.addEventListener('change',()=>{state.wt=Math.max(1,Math.min(10,+w.value||7));w.value=String(state.wt);broadcastLobby()});wLabel.append(w);config.append(wLabel);
    }
    add('b',host?'等待玩家加入':'等待房主開始');
    const list=add('ul',undefined,'online-players');const view=state.seats.slice(0,state.max);
    for(let i=0;i<state.max;i++){const li=document.createElement('li');const p=view[i];li.textContent=p?`${p.name}${i===0?'（房主）':''}${p.connected?'':'（斷線）'}`:`空位 ${i+1}`;list.append(li)}
    if(host){const actions=add('div',undefined,'online-actions');const go=document.createElement('button');go.type='button';go.className='primary';go.textContent='開始對局';go.disabled=state.seats.filter(x=>x.connected&&!x.ai).length<2;go.addEventListener('click',()=>{if(go.disabled)return;state.started=true;broadcastLobby();if(window.SakuraGameBridge)window.SakuraGameBridge.startOnlineGame()});actions.append(go)}
    const cancel=add('button','離開房間');cancel.addEventListener('click',()=>leaveRoom(true));
  };
  const renderLobbyList=players=>{
    if(!Array.isArray(players)||!players.every((p,i)=>p&&p.i===i&&validName(p.name)&&typeof p.connected==='boolean'))return;
    state.seats=players.map(p=>({...p}));renderRoom();
  };
  const broadcastLobby=()=>{
    const players=state.seats.slice(0,state.max).map((p,i)=>({i,name:p.name,connected:!!p.connected}));
    for(const p of state.seats)if(p.conn)send(p.conn,'lobby',{players,max:state.max,wt:state.wt,started:state.started});
    if(state.role==='host')renderRoom();
  };
  const hostFail=err=>{showStatus(cloudError(err),true);setEntry(true);state.started=false;};
  const resetPeer=()=>{if(state.pending)state.pending.resolve(null);if(state.prompt)state.prompt.resolve(0);for(const t of state.disconnectTimers.values())clearTimeout(t);state.disconnectTimers.clear();try{state.peer?.destroy()}catch{}state.peer=null;state.conn=null;state.role=null;state.started=false;state.ended=false;state.seats=[];state.pending=null;state.prompt=null;};
  const newHostPeer=(attempt=0)=>{
    if(!secureReady())return;
    resetPeer();state.role='host';state.ended=false;state.code=randomCode();state.session=state.code;state.name=cleanName($('onlineName').value);state.max=Math.max(2,Math.min(4,+$('hostMax')?.value||2));state.wt=Math.max(1,Math.min(10,+$('hostWt')?.value||7));
    showStatus('正在建立房間…');
    try{state.peer=new Peer(ROOM_PREFIX+state.code,{debug:1})}catch(e){hostFail(e);return}
    state.peer.on('open',()=>{state.seats=[{i:0,name:state.name,token:'host',connected:true,ai:false,conn:null}];renderRoom();showStatus('房間已建立。分享四碼房號，至少等一位玩家加入後即可開始。')});
    state.peer.on('connection',c=>attachHostConnection(c));
    state.peer.on('disconnected',()=>{showStatus('與配對服務暫時中斷，嘗試重新連線…',true);try{state.peer.reconnect()}catch{}});
    state.peer.on('error',e=>{if(e&&e.type==='unavailable-id'&&attempt<3){try{state.peer.destroy()}catch{};newHostPeer(attempt+1);return}hostFail(e)});
  };
  const markDisconnected=(conn)=>{
    if(state.ended)return;const seat=state.seats.find(p=>p&&p.conn===conn);if(!seat||seat.i===0)return;
    seat.connected=false;seat.conn=null;broadcastLobby();
    clearTimeout(state.disconnectTimers.get(seat.token));
    const timer=setTimeout(()=>{if(!seat.connected){seat.ai=true;seat.disconnectedAt=Date.now();if(window.SakuraGameBridge){window.SakuraGameBridge.setComputerSeat(seat.i,true);window.SakuraGameBridge.networkNotice(`${seat.name} 斷線超過 2 分鐘，已由電腦接手。`)}broadcastLobby()}},RECOVER_MS);
    state.disconnectTimers.set(seat.token,timer);
  };
  const attachHostConnection=conn=>{
    conn.on('data',data=>{try{handleHostData(conn,data)}catch{send(conn,'error',{message:'訊息格式錯誤，已忽略。'})}});
    conn.on('close',()=>markDisconnected(conn));
    conn.on('error',()=>markDisconnected(conn));
  };
  const hostSeatFor=conn=>state.seats.find(p=>p&&p.conn===conn);
  const handleHostData=(conn,data)=>{
    if(!baseValid(data))return;
    if(data.type==='hello'){
      if(typeof data.token!=='string'||!/^[A-Za-z0-9-]{16,80}$/.test(data.token)||!validName(data.name))return;
      let seat=state.seats.find(p=>p&&p.token===data.token);
      if(!seat){if(state.started||state.seats.filter(p=>p.connected&&!p.ai).length>=state.max){send(conn,'error',{message:'房間已滿或對局已開始，無法加入。'});return}const i=state.seats.findIndex((p,j)=>j>0&&p&&p.ai);const index=i>=0?i:state.seats.length;seat={i:index,name:data.name,token:data.token,connected:true,ai:false,conn};state.seats[index]=seat}
      else{if(seat.conn&&seat.conn!==conn)try{seat.conn.close()}catch{}seat.name=data.name;seat.connected=true;seat.ai=false;seat.conn=conn;clearTimeout(state.disconnectTimers.get(seat.token))}
      state.seats.sort((a,b)=>a.i-b.i);conn.seat=seat.i;
      send(conn,'welcome',{seat:seat.i,players:state.seats.map(p=>({i:p.i,name:p.name,connected:p.connected})),max:state.max,wt:state.wt,started:state.started});broadcastLobby();
      if(state.started&&window.SakuraGameBridge){window.SakuraGameBridge.setComputerSeat(seat.i,false);window.SakuraGameBridge.sendCurrentView(seat.i);}
      return;
    }
    const seat=hostSeatFor(conn);if(!seat||!seat.connected||seat.ai)return;
    if(data.type==='intent'){
      if(!state.started||!state.pending||state.pending.seat!==seat.i||data.action!==state.pending.action)return;
      if(data.action==='play'&&(!Number.isInteger(data.cardIndex)||data.cardIndex<0||data.cardIndex>1))return;
      if(data.action==='draw'&&Object.prototype.hasOwnProperty.call(data,'cardIndex'))return;
      if(state.pending.validate&&!state.pending.validate(data)){send(conn,'error',{message:'這個行動不符合目前回合規則。'});return;}
      state.pending.resolve(data);return;
    }
    if(data.type==='answer'){
      const p=state.prompt;if(!p||p.seat!==seat.i||data.requestId!==p.id||!Number.isInteger(data.index)||data.index<0||data.index>=p.options.length)return;
      p.resolve(data.index);return;
    }
    if(data.type==='leave'){
      seat.ai=true;seat.connected=false;seat.conn=null;broadcastLobby();if(window.SakuraGameBridge)window.SakuraGameBridge.networkNotice(`${seat.name} 離開，該座位由電腦接手。`);
    }
  };
  const clientFail=err=>{showStatus(cloudError(err),true);setEntry(true);try{state.peer?.destroy()}catch{}state.peer=null;state.conn=null;state.role=null};
  const dialClient=(attempt=0)=>{
    if(state.role!=='client'||!state.peer)return;
    let c;try{c=state.peer.connect(ROOM_PREFIX+state.code,{reliable:true,serialization:'json'})}catch(e){if(attempt<5){showStatus('連線中斷，正在重試…',true);setTimeout(()=>dialClient(attempt+1),2000)}else clientFail(e);return}
    state.conn=c;let opened=false;
    const retry=err=>{if(state.conn!==c||state.role!=='client')return;state.conn=null;if(attempt<5){showStatus('連線中斷，正在嘗試重新連回房間…',true);setTimeout(()=>dialClient(attempt+1),2000)}else if(err&&err.type==='peer-unavailable')hostLeft();else clientFail(err||{type:'network'})};
    const timeout=setTimeout(()=>{if(!opened)retry({type:'network'})},12000);
    c.on('open',()=>{opened=true;clearTimeout(timeout);send(c,'hello',{token:state.token,name:state.name})});
    c.on('data',data=>{try{handleClientData(data)}catch{showStatus('收到無效的房間資料，已忽略。',true)}});
    c.on('close',()=>retry({type:'network'}));c.on('error',e=>retry(e));
  };
  const connectClient=()=>{
    if(!secureReady())return;
    const code=$('onlineCode').value.trim().toUpperCase();if(!/^[A-HJ-NP-Z2-9]{4}$/.test(code)){showStatus('請輸入 4 碼英數房號。',true);return}
    resetPeer();state.role='client';state.code=code;state.session=code;state.token=localStorage.getItem('sakuraRoomToken')||randomId();try{localStorage.setItem('sakuraRoomToken',state.token)}catch{}state.name=cleanName($('onlineName').value);showStatus('連線中…');
    try{state.peer=new Peer(undefined,{debug:1})}catch(e){clientFail(e);return}
    state.peer.on('open',()=>dialClient(0));
    state.peer.on('disconnected',()=>{showStatus('與配對服務中斷，嘗試重連…',true);try{state.peer.reconnect()}catch{}});
    state.peer.on('error',e=>clientFail(e));
  };
  const clientSnapshotValid=v=>{
    if(!v||!Array.isArray(v.pl)||v.pl.length<2||v.pl.length>4||v.n!==v.pl.length||!Number.isInteger(v.viewer)||v.viewer!==state.seat||v.pl[v.viewer]==null)return false;
    if(!Number.isInteger(v.wt)||v.wt<1||v.wt>10||!Number.isInteger(v.round)||v.round<1||typeof v.show!=='boolean')return false;
    if(!Number.isInteger(v.cur)||v.cur<0||v.cur>=v.pl.length||!Number.isInteger(v.first)||v.first<0||v.first>=v.pl.length||!Array.isArray(v.dk)||v.dk.length>20||!v.dk.every(x=>x===0)||v.aside!==0)return false;
    if(v.spot!==null&&(!Number.isInteger(v.spot)||v.spot<1||v.spot>8))return false;
    if(!Array.isArray(v.pub)||v.pub.length>3||!v.pub.every(x=>Number.isInteger(x)&&x>=1&&x<=8))return false;
    if(!['draw','play','resolve',''].includes(v.netPhase)||typeof v.netStatus!=='string'||v.netStatus.length>140)return false;
    if(!Array.isArray(v.dealt)||v.dealt.length!==v.n||!v.dealt.every(x=>typeof x==='boolean'))return false;
    if(!v.pl.every((p,i)=>p&&p.i===i&&validName(p.nm)&&Array.isArray(p.h)&&p.h.length<=2&&p.h.every(card=>Number.isInteger(card)&&card>=0&&card<=8)&&Array.isArray(p.d)&&p.d.length<=16&&p.d.every(card=>Number.isInteger(card)&&card>=1&&card<=8)&&typeof p.alive==='boolean'&&typeof p.pr==='boolean'&&Number.isInteger(p.tk)&&p.tk>=0))return false;
    if(!v.pl[v.viewer].h.every(card=>card>=1&&card<=8))return false;
    if(v.show&&v.pl.some(p=>p.alive&&p.h.some(card=>card<1||card>8)))return false;
    if(!v.show&&v.pl.some((p,i)=>i!==v.viewer&&p.h.some(card=>card!==0)))return false;
    if(v.settle!=null&&(!Array.isArray(v.settle.w)||!Array.isArray(v.settle.fin)||v.settle.w.length>4||v.settle.fin.length>4||![...v.settle.w,...v.settle.fin].every(i=>Number.isInteger(i)&&i>=0&&i<v.n)))return false;
    if(v.log!=null&&(!Array.isArray(v.log)||v.log.length>40||!v.log.every(e=>Array.isArray(e)&&e.length===2&&Number.isInteger(e[0])&&typeof e[1]==='string'&&e[1].length<=80)))return false;
    return true;
  };
  const handleClientData=data=>{
    if(!baseValid(data))return;
    if(data.type==='error'){if(typeof data.message==='string')showStatus(data.message,true);return}
    if(data.type==='welcome'){
      if(!Number.isInteger(data.seat)||data.seat<1||data.seat>3||!validPlayerList(data.players)||!Number.isInteger(data.max)||data.max<2||data.max>4||typeof data.started!=='boolean')return;
      state.seat=data.seat;state.seats=data.players.map(x=>({...x}));state.max=data.max;state.wt=Number.isInteger(data.wt)?Math.max(1,Math.min(10,data.wt)):7;state.started=!!data.started;renderRoom();showStatus(state.started?'對局進行中，正在恢復你的視角…':'已加入房間，等待房主開始。');return;
    }
    if(data.type==='lobby'){if(!validPlayerList(data.players)||!Number.isInteger(data.max)||data.max<2||data.max>4||!Number.isInteger(data.wt)||data.wt<1||data.wt>10||typeof data.started!=='boolean')return;state.max=data.max;state.wt=data.wt;state.started=!!data.started;renderLobbyList(data.players);showStatus(state.started?'房主正在進行對局。':'已連線，等待房主開始。');return}
    if(data.type==='state'){
      if(!clientSnapshotValid(data.view))return;
      if(!state.started)state.started=true;
      if(window.SakuraGameBridge)window.SakuraGameBridge.receiveState(data.view);return;
    }
    if(data.type==='prompt'){
      if(typeof data.requestId!=='string'||data.requestId.length>80||typeof data.title!=='string'||data.title.length>80||!Array.isArray(data.options)||data.options.length<1||data.options.length>8||!data.options.every(x=>typeof x==='string'&&x.length<=60)||typeof data.sub!=='string'||data.sub.length>260)return;
      showPrompt(data);return;
    }
    if(data.type==='private'){
      if(!['peek','compare'].includes(data.kind)||typeof data.text!=='string'||data.text.length>220||(data.title!==undefined&&(typeof data.title!=='string'||data.title.length>24)))return;showPrivate(data.text,data.title);return;
    }
    if(data.type==='status'){if(typeof data.text==='string'&&data.text.length<=140&&window.SakuraGameBridge)window.SakuraGameBridge.networkNotice(data.text);return}
    if(data.type==='round-end'){
      if(!Array.isArray(data.winners)||data.winners.length>4||!data.winners.every(validName))return;
      const msg=`本局結束：${data.winners.join('、')} 獲勝。等待房主開始下一局…`;if(window.SakuraGameBridge)window.SakuraGameBridge.networkNotice(msg);return;
    }
    if(data.type==='room-end'){hostLeft();return}
    if(data.type==='match-end'){state.started=false;if(window.SakuraGameBridge)window.SakuraGameBridge.matchEnded();return}
  };
  const fillSub=(el,text)=>{el.replaceChildren();String(text).split(/(\[\[card:[1-8]\]\])/).forEach(part=>{const m=part.match(/^\[\[card:([1-8])\]\]$/);if(m&&typeof cd==='function'){const w=document.createElement('span');w.innerHTML=cd(+m[1],'md');el.append(w.firstElementChild)}else if(part)el.append(document.createTextNode(part))})};
  const showPrompt=data=>{
    const g=$('gp');g.replaceChildren();const box=document.createElement('div');box.className='gpb';const h=document.createElement('h3');h.textContent=data.title;box.append(h);if(data.sub){const sub=document.createElement('div');sub.className='gs';fillSub(sub,data.sub);box.append(sub)}const go=document.createElement('div');go.className='go';data.options.forEach((label,index)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>{send(state.conn,'answer',{requestId:data.requestId,index});g.classList.remove('on')});go.append(b)});box.append(go);g.append(box);g.classList.add('on');
  };
  const showPrivate=(text,title)=>{
    const g=$('gp');g.replaceChildren();const box=document.createElement('div');box.className='gpb';const h=document.createElement('h3');h.textContent=title||'只有你看得到';const sub=document.createElement('div');sub.className='gs';fillSub(sub,text);const go=document.createElement('div');go.className='go';const b=document.createElement('button');b.textContent='確定';b.addEventListener('click',()=>g.classList.remove('on'));go.append(b);box.append(h,sub,go);g.append(box);g.classList.add('on');
  };
  const hostLeft=()=>{
    if(state.role!=='client')return;state.started=false;state.conn=null;try{state.peer?.destroy()}catch{}state.peer=null;
    if(window.SakuraGameBridge)window.SakuraGameBridge.hostLeft();state.role=null;setEntry(true);showStatus('房主已離開，對局已結束。',true);
  };
  const open=()=>{resetPeer();$('onlineName').value=localStorage.getItem('sakuraPlayerName')||'玩家';const room=new URL(location.href).searchParams.get('room');if(room&&/^[A-HJ-NP-Z2-9]{4}$/i.test(room))$('onlineCode').value=room.toUpperCase();$('online').classList.add('on');$('main').classList.remove('pick');$('main').classList.add('online');showStatus('房主建立房間後，分享房號給其他玩家。')};
  const leaveRoom=(returnToMenu)=>{
    if(state.role==='host'&&state.peer){for(const p of state.seats)if(p.conn)send(p.conn,'room-end',{});}
    if(state.role==='client'&&state.conn)send(state.conn,'leave',{});
    for(const t of state.disconnectTimers.values())clearTimeout(t);resetPeer();
    if(returnToMenu){$('main').classList.remove('online','game','set');$('main').classList.add('on');if(window.setSakuraBgm)window.setSakuraBgm('lobby')}
    setEntry(true);showStatus('房間已離開。');
  };
  const waitIntent=(seat,action,validator=null,deadline=Date.now()+TURN_MS)=>new Promise(resolve=>{
    if(state.pending)return resolve(null);const player=state.seats[seat];if(!player||player.ai||!player.connected)return resolve(null);
    const id=randomId();state.pending={id,seat,action,resolve:null,validate:typeof validator==='function'?validator:null};
    const finish=value=>{if(!state.pending||state.pending.id!==id)return;clearInterval(tick);state.pending=null;resolve(value)};state.pending.resolve=value=>finish(value);
    const tick=setInterval(()=>{const sec=Math.max(0,Math.ceil((deadline-Date.now())/1000));if(window.SakuraGameBridge)window.SakuraGameBridge.setNetStatus(`等待${player.name}${action==='draw'?'抽牌':'出牌'} · ${sec} 秒`);if(sec<=0)finish(null)},1000);
  });
  const askRemote=(seat,title,options,sub,deadline=Date.now()+TURN_MS)=>new Promise(resolve=>{
    const player=state.seats[seat];if(!player||!player.connected||player.ai||player.autoTurn)return resolve(window.SakuraGameBridge?.timeoutChoice(seat,options));
    const id=randomId(),safe=options.map(x=>String(x.t).slice(0,60));
    const timer=setTimeout(()=>{if(state.prompt&&state.prompt.id===id){state.prompt=null;if(player)player.autoTurn=true;if(window.SakuraGameBridge)window.SakuraGameBridge.setComputerTurn(seat,true);resolve(window.SakuraGameBridge?.timeoutChoice(seat,options))}},Math.max(0,deadline-Date.now()));
    state.prompt={id,seat,options,resolve:index=>{clearTimeout(timer);state.prompt=null;resolve(options[index].v)}};
    const plainSub=String(sub||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,260);
    sendToSeat(seat,'prompt',{requestId:id,title:String(title).slice(0,80),sub:plainSub,options:safe});
  });
  const viewFor=(G,viewer)=>{
    if(!G||!Array.isArray(G.pl)||!Number.isInteger(viewer)||!G.pl[viewer])return null;
    const show=!!G.show;
    return{mode:'online-client',viewer,n:G.n,wt:G.wt,round:G.round,show,pl:G.pl.map(x=>({i:x.i,nm:x.nm,h:(show||x.i===viewer)?[...x.h]:x.h.map(()=>0),d:[...x.d],alive:!!x.alive,pr:!!x.pr,tk:x.tk||0,ko:!!x.ko})),first:G.first,cur:G.cur,dk:Array(G.dk.length).fill(0),aside:0,pub:[...G.pub],spot:G.spot||null,ready:1,sel:null,pick:0,pop:G.pop,hid:viewer===G.cur?G.hid:null,hidO:null,sw:G.sw?Array.from(G.sw):null,dealing:!!G.dealing,dealt:Array.isArray(G.dealt)?[...G.dealt]:Array(G.n).fill(true),dw:G.netPhase==='draw'?1:0,settle:G.settle?{w:[...G.settle.w],fin:[...G.settle.fin]}:null,log:(typeof LOG!=='undefined'?LOG:[]).slice(-40).map(e=>[e.r,String(e.t).slice(0,80)]),netPhase:G.netPhase||'',netStatus:G.netStatus||''};
  };
  const publishState=G=>{
    if(state.role!=='host'||!state.started||!G||G.mode!=='online')return;
    state.lastG=G;
    for(const p of state.seats){if(!p||!p.conn||!p.connected||p.ai)continue;const view=viewFor(G,p.i);if(view&&baseValid({v:VERSION,room:state.code,type:'state',view}))send(p.conn,'state',{view})}
  };
  const sendIntent=(action,extra={})=>state.role==='client'&&state.conn?send(state.conn,'intent',{action,...extra}):false;
  const sendSeatView=index=>{const G=state.lastG,p=state.seats[index];if(!G||!p||!p.conn)return false;publishState(G);return true};
  const matchEnded=()=>{for(const p of state.seats)if(p&&p.i>0&&p.conn)send(p.conn,'match-end',{})};
  const hostLeave=()=>{if(state.role==='host'){state.ended=true;if(state.pending)state.pending.resolve(null);if(state.prompt)state.prompt.resolve(0);for(const p of state.seats)if(p&&p.conn)send(p.conn,'room-end',{});setTimeout(()=>{try{state.peer?.destroy()}catch{}},350)}};
  const playersForGame=()=>{
    const a=Array.from({length:state.max},(_,i)=>{const p=state.seats[i];return p?{i,nm:p.name,h:[],d:[],alive:1,pr:0,tk:0,ai:!!p.ai||!p.connected,connected:!!p.connected,token:p.token}:{i,nm:`電腦 ${'ABC'[i-1]||'D'}`,h:[],d:[],alive:1,pr:0,tk:0,ai:true,connected:false}});
    return a;
  };
  const broadcastRoundEnd=winners=>{for(const p of state.seats)if(p&&p.i>0&&p.conn)send(p.conn,'round-end',{winners:winners.map(x=>x.nm)})};
  const notifyPrivate=(seat,kind,text,title)=>{if(seat>0)sendToSeat(seat,'private',{kind,title,text:String(text).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,220)})};
  const sendStatus=text=>{for(const p of state.seats)if(p&&p.i>0&&p.conn)send(p.conn,'status',{text:String(text).slice(0,140)})};
  const share=()=>{};
  $('onlineBack').addEventListener('click',()=>{resetPeer();$('online').classList.remove('on');$('main').classList.remove('online');$('main').classList.add('pick')});
  $('onlineCreate').addEventListener('click',()=>{try{localStorage.setItem('sakuraPlayerName',cleanName($('onlineName').value))}catch{};newHostPeer()});
  $('onlineJoin').addEventListener('click',()=>{try{localStorage.setItem('sakuraPlayerName',cleanName($('onlineName').value))}catch{};connectClient()});
  $('onlineCode').addEventListener('input',()=>{$('onlineCode').value=$('onlineCode').value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4)});
  Object.assign(window,{SakuraOnline:{open,leaveRoom,waitIntent,askRemote,publishState,viewFor,sendSeatView,sendIntent,playersForGame,broadcastRoundEnd,notifyPrivate,sendStatus,matchEnded,hostLeave,roomState:()=>state,share}});
})();
