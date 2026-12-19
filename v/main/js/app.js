/* ---- geometry measured from the original app ---- */
const BH=179,CAV_L=61,ARCH_TOP=61,ARCH_H=240,
      RP_L=105,RP_M0=105,RP_M1=205,RP_W=453,OVER=18,SNAP=75;
/* Repeat has two right caps. No input = infinite: rounded cap, nothing may follow.
   With an input = finite: the same cap cut off at a vertical edge, blocks may follow. */
const RP_CUT_FIN=426,
      CAV_R_INF=211, CAV_R_FIN=184,
      SOCK_INF=119.5, SOCK_FIN=92.5;

const scale=()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cu'))/182;
const pscale=()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pu'))/182;

/* ---- model ---- */
let stacks=[];            /* {id,x,y,items:[]} */
let uid=1;
let selectMode=false, marquee=null;
const selectedItems=new Set();
let itemBoxes=new Map();

/* ---- save / open (the board's program only — the custom recorded sound
   persists separately, see syncSensorMic/startRecording) ---- */
const PROGRAM_KEY='wedo:program';
const PROGRAM_FORMAT='wedo-cpe-program', PROGRAM_VERSION=1;
function serializeProgram(){
  return JSON.stringify({format:PROGRAM_FORMAT,version:PROGRAM_VERSION,stacks},null,2);
}
function applyProgram(data){
  if(!data||data.format!==PROGRAM_FORMAT||!Array.isArray(data.stacks))
    throw new Error('not a WeDo CPE program file');
  if(selectMode||selectedItems.size) setSelectMode(false);
  stacks=data.stacks;
  uid=1+stacks.reduce((m,st)=>Math.max(m,st.id||0),0);
}
let persistTimer=null;
function persistProgram(){
  clearTimeout(persistTimer);
  persistTimer=setTimeout(()=>{
    try{ localStorage.setItem(PROGRAM_KEY,serializeProgram()); }catch(e){}
  },250);
}
function restoreProgram(){
  try{
    const raw=localStorage.getItem(PROGRAM_KEY);
    if(raw) applyProgram(JSON.parse(raw));
  }catch(e){ /* corrupt or foreign data — start from an empty board instead of crashing */ }
}
/* ---- element factories ---- */
const FIELD={x:12,y:33,w:158,h:60};   /* white value field inside an input sprite */
const KEYCAP={x:86,y:44,w:58,h:50};   /* the face of the key, which has an A printed on it */
const EDITABLE=['NumberInput','TextInput'];

function blockEl(key,s,label){
  const m=S[key],d=document.createElement('div');d.className='wrap blk';
  d.style.width=(m.w*s)+'px';d.style.height=(m.h*s)+'px';
  if(m.custom){
    d.classList.add('custom-blk');
    d.style.background=m.colour;
    d.style.borderRadius=Math.round(18*s)+'px';
    const t=document.createElement('div');t.className='custom-label';
    t.style.fontSize=Math.round(m.h*0.22*s)+'px';
    t.textContent=m.label;
    d.appendChild(t);
  }else{
    const i=document.createElement('img');i.src=m.d;
    i.style.width=(m.cw*s)+'px';i.style.height=(m.ch*s)+'px';
    i.style.left=(-m.x0*s)+'px';i.style.top=(-m.y0*s)+'px';
    d.appendChild(i);
  }
  if(label!=null&&key==='StartOnKeyPressBlock'){
    const t=document.createElement('div'); t.className='kletter';
    t.style.left=(KEYCAP.x*s)+'px'; t.style.top=(KEYCAP.y*s)+'px';
    t.style.width=(KEYCAP.w*s)+'px'; t.style.height=(KEYCAP.h*s)+'px';
    t.style.fontSize=(Math.round(KEYCAP.h*0.74)*s)+'px';
    t.textContent=String(label);
    d.appendChild(t);
  }
  if(label!=null&&EDITABLE.indexOf(key)>=0){
    const t=document.createElement('div');t.className='ival';
    t.style.left=(FIELD.x*s)+'px'; t.style.top=(FIELD.y*s)+'px';
    t.style.width=(FIELD.w*s)+'px'; t.style.height=(FIELD.h*s)+'px';
    t.style.fontSize=(Math.round(FIELD.h*0.62)*s)+'px';
    t.textContent=String(label);
    d.appendChild(t);
  }
  return d;
}

/* an input lives either in a socket (on its parent) or loose on the canvas */
const inputKeyOf=h => h.t==='i'?h.key:h.input;
const inputValOf=h => h.t==='i'?h.value:h.inputValue;
function setInputVal(h,v){ if(h.t==='i') h.value=v; else h.inputValue=v; }
function archEl(contentW,s,finite){
  const m=S.RepeatBlock,capEnd=finite?RP_CUT_FIN:RP_W,capW=capEnd-RP_M1,
        total=contentW+(CAV_L+(finite?CAV_R_FIN:CAV_R_INF))*s,
        midW=total-(RP_L+capW)*s;
  const box=document.createElement('div');box.className='wrap blk';
  box.style.width=total+'px';box.style.height=(ARCH_H*s)+'px';
  const sl=(x,w,dw,off)=>{const c=document.createElement('div');
    c.style.cssText='position:absolute;top:0;overflow:hidden;height:'+(ARCH_H*s)+'px;left:'+x+'px;width:'+w+'px';
    const i=document.createElement('img');i.src=m.d;
    i.style.cssText='position:absolute;top:0;height:'+(ARCH_H*s)+'px;width:'+dw+'px;left:'+off+'px';
    c.appendChild(i);box.appendChild(c);};
  sl(0,RP_L*s,RP_W*s,0);
  const k=midW/((RP_M1-RP_M0)*s);
  sl(RP_L*s,midW,RP_W*s*k,-RP_M0*s*k);
  sl(RP_L*s+midW,capW*s,RP_W*s,-RP_M1*s);
  return box;
}

/* ---- layout: renders a sequence, collects snap anchors ---- */
function buildSeq(items,x,y,s,ctx,stack,inLoop){
  /* an input sitting loose on the canvas is not a link in a chain —
     code blocks must not be able to snap onto it */
  let w=0,sealed=items.some(it=>it.t==='i');
  const at=(el,px,py,ref)=>{el.style.left=px+'px';el.style.top=py+'px';
    if(ref) el.__ref=ref;
    if(ref&&ref.type==='item'&&ctx.map) ctx.map.set(ref.arr[ref.index],el);
    ctx.el.appendChild(el);};
  items.forEach((it,idx)=>{
    if(ctx.anchors&&!sealed) ctx.anchors.push({kind:'seq',arr:items,index:idx,x:x+w,y:y,stack,inLoop:!!inLoop});
    if(it.t==='r'){
      const probe={el:document.createDocumentFragment(),anchors:null};
      const inner=buildSeq(it.children,0,0,s,probe,stack,true);
      const childW=Math.max(inner,S.MotorOffBlock.w*s);
      const fin=!!it.input;
      const rightW=(fin?CAV_R_FIN:CAV_R_INF)*s;
      const aw=childW+CAV_L*s+rightW;
      const archBox=archEl(childW,s,fin);
      at(archBox,x+w,y-ARCH_TOP*s,{type:'item',arr:items,index:idx,stack});
      buildSeq(it.children,x+w+CAV_L*s,y,s,ctx,stack,true);
      const sx=x+w+aw-(fin?SOCK_FIN:SOCK_INF)*s;
      if(ctx.anchors) ctx.anchors.push({kind:'socket',item:it,x:sx,y:y+BH*s});
      let inpEl=null, inpRect=null;
      if(it.input){
        const im=S[it.input], ix=sx-im.w*s/2, iy=y+(BH-OVER)*s;
        inpEl=blockEl(it.input,s,it.inputValue);
        inpRect={x:ix,y:iy,w:im.w*s,h:im.h*s};
        at(inpEl,ix,iy,{type:'input',item:it,arr:items,index:idx,stack});
      }
      if(ctx.boxes){
        const rects=[
          {x:x+w,y:y-ARCH_TOP*s,w:aw,h:ARCH_TOP*s},
          {x:x+w,y:y,w:CAV_L*s,h:BH*s},
          {x:x+w+CAV_L*s+childW,y:y,w:rightW,h:BH*s},
        ];
        if(inpRect) rects.push(inpRect);
        const bx0=x+w, by0=y-ARCH_TOP*s;
        const bx1=Math.max(x+w+aw,inpRect?inpRect.x+inpRect.w:0);
        const by1=Math.max(y-ARCH_TOP*s+ARCH_H*s,inpRect?inpRect.y+inpRect.h:0);
        ctx.boxes.set(it,{item:it,stack,arr:items,index:idx,inLoop:!!inLoop,
          ux:(x+w)/s,uy:y/s,rects,bounds:{x:bx0,y:by0,w:bx1-bx0,h:by1-by0},
          els:inpEl?[archBox,inpEl]:[archBox]});
      }
      if(!fin) sealed=true;
      w+=aw;
    } else if(it.t==='i'){
      const im=S[it.key], iel=blockEl(it.key,s,it.value);
      at(iel,x+w,y,{type:'item',arr:items,index:idx,stack});
      if(ctx.boxes){
        const rect={x:x+w,y:y,w:im.w*s,h:im.h*s};
        ctx.boxes.set(it,{item:it,stack,arr:items,index:idx,inLoop:!!inLoop,
          ux:(x+w)/s,uy:y/s,rects:[rect],bounds:rect,els:[iel]});
      }
      w+=im.w*s;
    } else {
      const m=S[it.key];
      const bel=blockEl(it.key,s,it.letter);
      if(ctx.anchors&&stack&&stack.items===items&&idx===0&&STARTS.has(it.key)){
        const slot=stackHubSlot(stack);
        const showHub=(typeof connectedHubs==='function'&&connectedHubs().length>1)||slot>1;
        if(showHub){
          const sb=document.createElement('button');
          sb.type='button';sb.className='stackhub';sb.dataset.slot=String(slot);
          sb.textContent='#'+slot;
          sb.title='Hub #'+slot+' (tap to switch)';
          sb.__stack=stack;
          bel.appendChild(sb);
        }
      }
      if(ctx.anchors&&stack&&MOTOR_BLOCKS.has(it.key)){
        const slot=stackHubSlot(stack);
        const targetHub=typeof hubForSlot==='function'?hubForSlot(slot):undefined;
        const port=motorBlockPort(it);
        const showPort=(targetHub&&hasTwoMotors(targetHub))||port!=null;
        if(showPort){
          const mp=document.createElement('button');
          mp.type='button';mp.className='motorport';mp.dataset.mport=port?String(port):'all';
          mp.textContent=port?'P'+port:'1+2';
          mp.title=port?('Motor port '+port+' (tap to switch)'):'Both motor ports (tap to switch)';
          mp.__item=it;mp.__stack=stack;
          bel.appendChild(mp);
        }
      }
      const by=y+(BH-m.h)*s;
      at(bel,x+w,by,{type:'item',arr:items,index:idx,stack});
      let inpEl=null, inpRect=null;
      if(SOCKETED.has(it.key)){
        const sx=x+w+m.w*s/2;
        if(ctx.anchors) ctx.anchors.push({kind:'socket',item:it,x:sx,y:y+BH*s});
        if(it.input){
          const im=S[it.input], ix=sx-im.w*s/2, iy=y+(BH-OVER)*s;
          inpEl=blockEl(it.input,s,it.inputValue);
          inpRect={x:ix,y:iy,w:im.w*s,h:im.h*s};
          at(inpEl,ix,iy,{type:'input',item:it,stack});
        }
      }
      if(ctx.boxes){
        const bodyRect={x:x+w,y:by,w:m.w*s,h:m.h*s};
        const rects=inpRect?[bodyRect,inpRect]:[bodyRect];
        const bx0=Math.min(bodyRect.x,inpRect?inpRect.x:bodyRect.x);
        const by0=Math.min(bodyRect.y,inpRect?inpRect.y:bodyRect.y);
        const bx1=Math.max(bodyRect.x+bodyRect.w,inpRect?inpRect.x+inpRect.w:0);
        const by1=Math.max(bodyRect.y+bodyRect.h,inpRect?inpRect.y+inpRect.h:0);
        ctx.boxes.set(it,{item:it,stack,arr:items,index:idx,inLoop:!!inLoop,
          ux:(x+w)/s,uy:y/s,rects,bounds:{x:bx0,y:by0,w:bx1-bx0,h:by1-by0},
          els:inpEl?[bel,inpEl]:[bel]});
      }
      w+=m.w*s;
    }
  });
  if(ctx.anchors&&!sealed) ctx.anchors.push({kind:'seq',arr:items,index:items.length,x:x+w,y:y,stack,inLoop:!!inLoop});
  return w;
}

/* Everything below the rendering code used to live in this file. It is now
   split by concern, and this file keeps only the app shell: layout/rendering,
   the drag-and-drop editor, the dialogs, save/open, and hub connection.

   js/blocks/core.js      shared block data, the sensor bus (port dispatch,
                          event counting, configurePort/sendOut/writeOut) and
                          the execution engine (execBlock/execSeq/execRepeat/
                          runStack/sleep/until/haltEverything).
   js/blocks/*.js         one file per hub device — Tilt, Motion, Motor,
                          RgbLight, PiezoTonePlayer, sound, display, messaging.
                          Each owns its own state, constants and exec* methods,
                          which core.js's execBlock dispatches to. STATE_KEYS
                          lives in tilt-sensor.js.
   js/telemetry/*.js      hub-internal readings (button/battery,
                          voltage/current) that feed the hub panel. */

/* ---- display area wiring (see js/blocks/display.js) ---- */
wireDisplayChrome();

let anchors=[], ejectAnim=null;

/* Where an ejected input should land: down and to the side, and not on top of
   something that is already there. */
function occupiedRects(){
  const sheet=document.getElementById('sheet');
  return Array.prototype.map.call(sheet.querySelectorAll('.wrap'),
    e=>({x:e.offsetLeft,y:e.offsetTop,w:e.offsetWidth,h:e.offsetHeight}));
}
function overlapFrac(a,b){
  const ix=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
  const iy=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  if(!ix||!iy) return 0;
  return (ix*iy)/Math.min(a.w*a.h, b.w*b.h);   /* 90% of the smaller block counts */
}
function findFreeSpot(base,w,h,s){
  const stepX=w*0.62, stepY=h+16*s;
  const tries=[[stepX,stepY],[-stepX,stepY],[stepX*2,stepY],[-stepX*2,stepY],
               [stepX,stepY*2],[-stepX,stepY*2],[stepX*2,stepY*2],[-stepX*2,stepY*2],
               [0,stepY*2],[stepX*3,stepY],[0,stepY*3]];
  const rects=occupiedRects();
  for(let i=0;i<tries.length;i++){
    const cand={x:base.x+tries[i][0], y:base.y+tries[i][1], w:w, h:h};
    if(cand.x<6||cand.y<6) continue;
    let worst=0;
    for(let k=0;k<rects.length;k++) worst=Math.max(worst,overlapFrac(cand,rects[k]));
    if(worst<0.9) return cand;
  }
  return {x:base.x+tries[0][0], y:base.y+tries[0][1]};
}

function render(){
  persistProgram();
  const sheet=document.getElementById('sheet');
  [...sheet.querySelectorAll('.wrap')].forEach(e=>e.remove());
  const s=scale();
  anchors=[];
  itemEl=new Map();
  itemBoxes=new Map();
  const ctx={el:sheet,anchors,map:itemEl,boxes:itemBoxes};
  /* stack positions are held unscaled; multiplying here keeps the gaps between
     programs in proportion to the blocks at every zoom level */
  stacks.forEach(st=>buildSeq(st.items,st.x*s,st.y*s,s,ctx,st));
  document.getElementById('empty').style.display=stacks.length?'none':'block';
  highlighted.forEach(it=>{const e=itemEl.get(it);if(e)e.classList.add('exec');});
  syncSensorMic();
  if(ejectAnim){
    const e=itemEl.get(ejectAnim.item);
    if(e){
      e.style.setProperty('--dx',ejectAnim.dx+'px');
      e.style.setProperty('--dy',ejectAnim.dy+'px');
      e.classList.add('ejecting');
    }
    ejectAnim=null;
  }
  for(const it of [...selectedItems]){
    if(!itemBoxes.has(it)) selectedItems.delete(it);
  }
  paintSelection();
}

/* ---- palette ---- */
/* each tab is tinted like the blocks it holds; TAB_COLOUR is now in
   js/blocks/core.js since registerCustomBlock() also needs it */
let activeTab=0;
function drawTray(){
  const tabs=document.getElementById('traytabs'); tabs.innerHTML='';
  ORDER.forEach(([g],i)=>{
    const b=document.createElement('button');
    b.className='tab'+(i===activeTab?' on':'');
    b.textContent=g;
    b.style.color=TAB_COLOUR[g]||'#5b6b7a';
    b.onclick=()=>{ activeTab=i; drawTray(); };
    tabs.appendChild(b);
  });
  const tray=document.getElementById('tray'); tray.innerHTML='';
  const s=pscale();
  const d=document.createElement('div'); d.className='grp';
  /* fixed to the tallest block there is — the repeat arch — so the toolbar
     does not change height as you move between tabs */
  d.style.height=(ARCH_H*s)+'px';
  ORDER[activeTab][1].forEach(([key,label])=>{
    const h=document.createElement('div');h.className='pitem';h.title=label;h.dataset.key=key;
    const e=key==='RepeatBlock'?archEl(S.MotorOffBlock.w*s,s,false):blockEl(key,s);
    e.style.position='relative';h.appendChild(e);d.appendChild(h);
  });
  tray.appendChild(d);
  tray.scrollLeft=0;
}

/* ---- coordinate helpers ---- */
const stageEl=()=>document.getElementById('stage');
function toSheet(clientX,clientY){
  const r=stageEl().getBoundingClientRect();
  return {x:clientX-r.left+stageEl().scrollLeft, y:clientY-r.top+stageEl().scrollTop};
}

/* ---- dragging ---- */
let drag=null;   /* {payload,grabX,grabY,w,h} */
const ghost=document.getElementById('ghost'),
      caret=document.getElementById('caret'),
      ring=document.getElementById('ring'),
      band=document.getElementById('band'),
      selbox=document.getElementById('selbox'),
      selbar=document.getElementById('selbar'),
      selbtn=document.getElementById('selbtn');

/* ---- area selection (marquee select, duplicate, delete) ---- */
const rectsIntersect=(a,b)=>
  a.x<=b.x+b.w && a.x+a.w>=b.x && a.y<=b.y+b.h && a.y+a.h>=b.y;
const marqueeMatches=ev=>
  marquee&&(marquee.pointerId==null||ev.pointerId==null||ev.pointerId===marquee.pointerId);
const marqueeRect=m=>{
  const x=Math.min(m.sx,m.cx), y=Math.min(m.sy,m.cy);
  return {x,y,w:Math.abs(m.cx-m.sx),h:Math.abs(m.cy-m.sy)};
};
function positionSelectionBar(){
  if(selectedItems.size===0||marquee){ selbar.classList.remove('open'); return; }
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  selectedItems.forEach(it=>{
    const b=itemBoxes.get(it); if(!b) return;
    x0=Math.min(x0,b.bounds.x); y0=Math.min(y0,b.bounds.y);
    x1=Math.max(x1,b.bounds.x+b.bounds.w); y1=Math.max(y1,b.bounds.y+b.bounds.h);
  });
  if(!isFinite(x0)){ selbar.classList.remove('open'); return; }
  selbar.classList.add('open');
  const stage=stageEl(), work=document.getElementById('work');
  const wRect=work.getBoundingClientRect(), sRect=stage.getBoundingClientRect();
  if(!(wRect.width>0&&wRect.height>0)){
    selbar.style.left='16px'; selbar.style.top='16px'; return;
  }
  const barW=selbar.offsetWidth||104, barH=selbar.offsetHeight||56;
  const vx0=x0-stage.scrollLeft+(sRect.left-wRect.left);
  const vy0=y0-stage.scrollTop +(sRect.top -wRect.top);
  const vx1=x1-stage.scrollLeft+(sRect.left-wRect.left);
  const vy1=y1-stage.scrollTop +(sRect.top -wRect.top);
  let left=(vx0+vx1-barW)/2;
  let top=vy0-barH-12;
  if(top<12) top=vy1+12;
  left=Math.max(12,Math.min(wRect.width-barW-12,left));
  top=Math.max(12,Math.min(wRect.height-barH-12,top));
  selbar.style.left=Math.round(left)+'px';
  selbar.style.top=Math.round(top)+'px';
}
function paintSelection(){
  document.querySelectorAll('#sheet .blk.selected').forEach(el=>el.classList.remove('selected'));
  const markItem=it=>{
    const b=itemBoxes.get(it); if(!b) return;
    b.els.forEach(el=>el.classList.add('selected'));
    if(it.t==='r'&&Array.isArray(it.children)) it.children.forEach(markItem);
  };
  selectedItems.forEach(markItem);
  positionSelectionBar();
}
function clearSelection(){
  selectedItems.clear();
  paintSelection();
}
function setSelectMode(on){
  selectMode=!!on;
  selbtn.classList.toggle('active',selectMode);
  selbtn.setAttribute('aria-pressed',selectMode?'true':'false');
  stageEl().classList.toggle('selecting',selectMode);
  if(selectMode){
    if(panDrag){ panDrag=null; stageEl().classList.remove('panning'); }
    clearHold(pending); pending=null;
    if(drag){
      ghost.style.display='none'; ghost.innerHTML='';
      caret.style.display=ring.style.display=band.style.display='none';
      document.getElementById('tray').classList.remove('over');
      drag=null;
    }
    flashBanner('Drag around blocks to select them, or tap a block. Press Esc to exit.');
  }else{
    marquee=null;
    selbox.style.display='none';
    clearSelection();
  }
}
function updateSelectionFromRect(rect){
  selectedItems.clear();
  itemBoxes.forEach((box,it)=>{
    if(box.rects.some(r=>rectsIntersect(rect,r))) selectedItems.add(it);
  });
  for(const it of [...selectedItems]){
    if(it.t==='r'&&Array.isArray(it.children)){
      it.children.forEach(ch=>selectedItems.delete(ch));
    }
  }
  paintSelection();
}
function deleteSelected(){
  if(selectedItems.size===0) return;
  let removed=0;
  const touches=items=>items.some(it=>selectedItems.has(it)||(it.t==='r'&&Array.isArray(it.children)&&touches(it.children)));
  const kept=[];
  stacks.forEach(st=>{
    if(touches(st.items)) stopStack(st);
    const next=[];
    st.items.forEach(it=>{
      if(selectedItems.has(it)){ removed++; return; }
      if(it.t==='r'&&Array.isArray(it.children)){
        const ch=[];
        it.children.forEach(c=>{ if(selectedItems.has(c)) removed++; else ch.push(c); });
        it.children=ch;
      }
      next.push(it);
    });
    if(next.length===0) return;
    st.items=next;
    if(!(st.items[0]&&st.items[0].t==='b'&&STARTS.has(st.items[0].key))) delete st.hub;
    kept.push(st);
  });
  stacks=kept;
  setSelectMode(false);
  render();
  log('deleted '+removed+' selected block'+(removed===1?'':'s'));
  flashBanner('Deleted '+removed+' block'+(removed===1?'':'s'));
}
function duplicateSelected(){
  if(selectedItems.size===0) return;
  const runs=[];
  const collectRuns=(arr,st,allowHub)=>{
    let i=0;
    while(i<arr.length){
      if(!selectedItems.has(arr[i])){
        if(arr[i].t==='r'&&Array.isArray(arr[i].children)) collectRuns(arr[i].children,st,false);
        i++;continue;
      }
      const start=i;
      while(i<arr.length&&selectedItems.has(arr[i])) i++;
      const slice=arr.slice(start,i);
      const box=itemBoxes.get(slice[0]);
      const keepHub=allowHub&&start===0&&st.hub>1&&slice[0].t==='b'&&STARTS.has(slice[0].key)?st.hub:undefined;
      runs.push({items:slice,ux:box?box.ux:st.x,uy:box?box.uy:st.y,hub:keepHub});
    }
  };
  stacks.forEach(st=>collectRuns(st.items,st,true));
  if(!runs.length) return;
  const s=scale();
  const maxX=Math.max(10,3200/s-220), maxY=Math.max(10+ARCH_TOP,1800/s-ARCH_H-80);
  runs.forEach(run=>{
    const cloned=run.items.map(it=>JSON.parse(JSON.stringify(it)));
    const nx=Math.max(10,Math.min(maxX,run.ux+40));
    const ny=Math.max(10+ARCH_TOP,Math.min(maxY,run.uy+ARCH_H+60));
    const st={id:uid++,x:nx,y:ny,items:cloned};
    if(run.hub>1) st.hub=run.hub;
    stacks.push(st);
  });
  setSelectMode(false);
  render();
  log('duplicated '+runs.length+' selection group'+(runs.length===1?'':'s'));
  flashBanner('Duplicated '+runs.length+' group'+(runs.length===1?'':'s'));
}

/* a bare loop dragged over a run of blocks swallows them instead of being refused */
function isBareLoop(p){
  return p.kind==='chain'&&p.items.length===1&&p.items[0].t==='r'
         &&p.items[0].children.length===0;
}
const wrapsAt=(p,a)=>isBareLoop(p)&&a.kind==='seq'&&a.index<a.arr.length;

function ghostFor(payload,s){
  ghost.innerHTML='';
  const holder=document.createElement('div');
  holder.style.cssText='position:relative';
  if(payload.kind==='input'){
    const e=blockEl(payload.key,s,payload.value);e.style.position='relative';holder.appendChild(e);
    ghost.appendChild(holder);return {w:S[payload.key].w*s,h:S[payload.key].h*s};
  }
  const ctx={el:holder,anchors:null};
  const w=buildSeq(payload.items,0,ARCH_TOP*s,s,ctx,null);
  holder.style.width=w+'px';holder.style.height=(ARCH_H*s)+'px';
  ghost.appendChild(holder);
  return {w,h:BH*s};
}

function startDrag(payload,ev,grabX,grabY){
  const s=scale();
  const g=ghostFor(payload,s);
  drag={payload,grabX,grabY,w:g.w,h:g.h};
  moveGhost(ev.clientX,ev.clientY);
  ghost.style.display='block';
}
function moveGhost(cx,cy){
  ghost.style.transform='translate('+(cx-drag.grabX)+'px,'+(cy-drag.grabY-(drag.payload.kind==='input'?0:ARCH_TOP*scale()))+'px)';
}

function bestAnchor(){
  if(!drag) return null;
  const r=stageEl().getBoundingClientRect();
  const gx=lastX-drag.grabX-r.left+stageEl().scrollLeft;
  const gy=lastY-drag.grabY-r.top +stageEl().scrollTop;
  let best=null,bd=SNAP;
  anchors.forEach(a=>{
    if(drag.payload.kind==='input'){
      if(a.kind!=='socket') return;      /* an occupied socket is fine — the old one pops out */
      const parent=a.item.t==='r'?'RepeatBlock':a.item.key;
      if(!canAccept(parent,drag.payload.key)) return;
      const d=Math.hypot(a.x-(gx+drag.w/2), a.y-(gy+OVER*scale()));
      if(d<bd){bd=d;best=a;}
    } else {
      if(a.kind!=='seq') return;
      const first=drag.payload.items[0];
      if(a.inLoop&&drag.payload.items.some(it=>it.t==='r')) return;
      /* Nothing may ever sit after an infinite loop. Two ways that could happen:
         dropping past one that already exists, or dropping one in front of
         blocks that would then trail it. Both are refused here. */
      if(a.arr.slice(0,a.index).some(it=>it.t==='r'&&!it.input)) return;
      if(drag.payload.items.some(it=>it.t==='r'&&!it.input)&&a.index!==a.arr.length){
        /* an empty loop may still land here if it encloses the rest of the chain,
           since then nothing is left trailing it — but it can't swallow a loop */
        if(!(isBareLoop(drag.payload)&&!a.arr.slice(a.index).some(it=>it.t==='r'))) return;
      }
      const isStart=first.t==='b'&&STARTS.has(first.key);
      const arrIsTop=a.stack&&a.stack.items===a.arr;
      if(isStart&&(a.index!==0||!arrIsTop)) return;
      if(!isStart&&a.index===0&&a.arr[0]&&a.arr[0].t==='b'&&STARTS.has(a.arr[0].key)) return;
      /* Joining on the right lines the chain's LEFT edge up with the join.
         Joining on the left lines its RIGHT edge up instead, so measure both
         and take whichever the user is actually closer to. */
      let dx=Math.abs(a.x-gx);
      if(a.index<a.arr.length) dx=Math.min(dx,Math.abs(a.x-(gx+drag.w)));
      const d=Math.hypot(dx, a.y-gy);
      if(d<bd){bd=d;best=a;}
    }
  });
  return best;
}
function showIndicator(a){
  const s=scale();
  caret.style.display=ring.style.display=band.style.display='none';
  if(!a) return;
  if(drag&&wrapsAt(drag.payload,a)){
    const endA=anchors.find(z=>z.kind==='seq'&&z.arr===a.arr&&z.index===a.arr.length);
    const endX=endA?endA.x:a.x+S.MotorOffBlock.w*s;
    band.style.display='block';
    band.style.left=(a.x-8)+'px';band.style.top=(a.y-ARCH_TOP*s)+'px';
    band.style.width=(endX-a.x+16)+'px';band.style.height=(ARCH_H*s)+'px';
    return;
  }
  if(a.kind==='seq'){
    caret.style.display='block';
    caret.style.left=(a.x-4)+'px';caret.style.top=(a.y-6)+'px';
    caret.style.width='8px';caret.style.height=(BH*s+12)+'px';
  } else {
    const w=S.NumberInput.w*s,h=S.NumberInput.h*s;
    ring.style.display='block';
    ring.classList.toggle('replace',!!a.item.input);
    ring.style.left=(a.x-w/2)+'px';ring.style.top=(a.y-OVER*s)+'px';
    ring.style.width=w+'px';ring.style.height=h+'px';
  }
}

let lastX=0,lastY=0;
let pending=null;
/* mouse-drag panning of the blank canvas: touch already scrolls #stage
   natively (touch-action:pan-x pan-y), but a mouse press over empty space
   does nothing on its own, so without this the hidden scrollbar would have
   been the only way to pan sideways with a mouse */
let panDrag=null;
/* two-finger pinch to zoom: touch-action:pan-x pan-y already tells the
   browser not to handle pinch itself (and the viewport meta blocks page
   zoom too), so a second touch has nowhere to go unless we drive it. */
const touchPts=new Map();   /* pointerId -> {x,y} */
let pinch=null;             /* {dist,cu0} */
const touchDist=()=>{
  const [a,b]=[...touchPts.values()];
  return Math.hypot(a.x-b.x,a.y-b.y);
};
addEventListener('pointerdown',ev=>{
  if(ev.button!==undefined&&ev.button!==0) return;
  if(ev.pointerType==='touch'&&ev.target.closest('#stage')){
    touchPts.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});
    if(touchPts.size===2){
      if(drag) finishDrag(lastX,lastY);   /* safely drop whatever was mid-drag */
      if(marquee){ marquee=null; selbox.style.display='none'; }
      clearHold(pending);pending=null;
      pinch={dist:touchDist(),cu0:cu};
    }
    if(touchPts.size>=2){ ev.preventDefault(); return; }
  }
  if(selectMode){
    if(ev.target&&ev.target.closest&&ev.target.closest('.pitem')){
      setSelectMode(false);
    }else if(ev.target&&ev.target.closest&&ev.target.closest('#stage')){
      const pt=toSheet(ev.clientX,ev.clientY);
      marquee={sx:pt.x,sy:pt.y,cx:pt.x,cy:pt.y,scx:ev.clientX,scy:ev.clientY,
               pointerId:ev.pointerId,moved:false};
      ev.preventDefault();
      return;
    }
  }
  if(ev.pointerType==='mouse'&&ev.target.closest('#stage')&&!ev.target.closest('.blk')){
    const stage=stageEl();
    panDrag={sx:ev.clientX,sy:ev.clientY,left:stage.scrollLeft,top:stage.scrollTop};
    stage.classList.add('panning');
    ev.preventDefault();
    return;
  }
  const pit=ev.target.closest('.pitem');
  if(pit){
    /* no preventDefault here: a sideways swipe must reach the tray as a scroll.
       The block is only lifted once the finger moves upward (see pointermove). */
    pending={from:'tray',key:pit.dataset.key,rect:pit.getBoundingClientRect(),
             sx:ev.clientX,sy:ev.clientY,pt:ev.pointerType,t0:Date.now()};
    lastX=ev.clientX;lastY=ev.clientY;return;
  }
  const sh=ev.target.closest('.stackhub');
  if(sh&&sh.__stack&&document.getElementById('sheet').contains(sh)){
    ev.preventDefault();ev.stopPropagation();
    const st=sh.__stack;
    stopStack(st);
    const maxSlot=Math.max(1,Math.min(MAX_HUBS,connectedHubs().length));
    const cur=stackHubSlot(st);
    const next=cur>=maxSlot?1:cur+1;
    if(next===1) delete st.hub; else st.hub=next;
    log('stack assigned to Hub #'+next);
    render();return;
  }
  const mp=ev.target.closest('.motorport');
  if(mp&&mp.__item&&document.getElementById('sheet').contains(mp)){
    ev.preventDefault();ev.stopPropagation();
    const it=mp.__item, st=mp.__stack;
    if(st) stopStack(st);
    const targetHub=st&&typeof hubForSlot==='function'?hubForSlot(stackHubSlot(st)):undefined;
    if(!(targetHub&&hasTwoMotors(targetHub))){
      delete it.port;
      log('motor port reset to both ports');
    }else{
      const cur=motorBlockPort(it);
      const next=cur==null?1:(cur===1?2:null);
      if(next==null) delete it.port; else it.port=next;
      log('motor port set to '+(next?'P'+next:'both ports'));
    }
    render();return;
  }
  const el=ev.target.closest('.blk');
  if(el&&el.__ref&&document.getElementById('sheet').contains(el)){
    pending={from:'sheet',el,ref:el.__ref,rect:el.getBoundingClientRect(),
             sx:ev.clientX,sy:ev.clientY,pt:ev.pointerType,t0:Date.now()};
    pending.hold=setTimeout(holdFired,600);
    lastX=ev.clientX;lastY=ev.clientY;ev.preventDefault();
  }
},true);

/* A long press is ours — used to pick the key letter — so the browser's own
   context menu must not appear on top of it. Text areas keep theirs so the
   diagnostics log can still be selected and copied. */
addEventListener('contextmenu',ev=>{
  const t=ev.target;
  if(t&&t.closest&&t.closest('#diag')) return;   /* only the diagnostics log */
  ev.preventDefault();
});

const clearHold=p=>{ if(p&&p.hold){ clearTimeout(p.hold); p.hold=null; } };
/* a long press on a Start On Key Press block picks its letter */
function holdFired(){
  if(!pending||drag||pending.from!=='sheet') return;
  const ref=pending.ref;
  if(ref.type!=='item') return;
  const it=ref.arr[ref.index];
  if(it&&it.t==='b'&&it.key==='StartOnKeyPressBlock'){
    pending.consumed=true;
    openLetterPicker(it);
  }
}

/* a press only becomes a drag once the pointer travels far enough;
   a press that never travels is a tap, which is how programs are started */
function beginDrag(ev){
  const p=pending;pending=null;clearHold(p);
  if(p.from==='tray'){
    const key=p.key;
    const payload=INPUTS.has(key)
      ? {kind:'input',key,value:defaultValueFor(key)}
      : {kind:'chain',items:[mkItem(key)]};
    const s=scale(),ps=pscale(),k=s/ps,isArch=key==='RepeatBlock';
    startDrag(payload,ev,(p.sx-p.rect.left)*k,(p.sy-p.rect.top-(isArch?ARCH_TOP*ps:0))*k);
    return;
  }
  const ref=p.ref,r=p.rect,s=scale();
  if(ref.stack) stopStack(ref.stack);          /* editing a running program halts it */
  let payload,isArch=false,origin=null;
  if(ref.type==='input'){
    origin=ref.item;
    payload={kind:'input',key:ref.item.input,value:ref.item.inputValue};
    ref.item.input=null; ref.item.inputValue=undefined;
    /* a Light block's custom colour belongs to the socket's contents, not to
       the block: leaving it behind would keep overriding whatever is plugged
       in next, since execLight checks customRGB before the attached input */
    delete ref.item.customRGB;
    if(ref.item.t==='r'&&ref.arr&&ref.index<ref.arr.length-1){
      const trailing=ref.arr.splice(ref.index+1);
      const st=ref.stack;
      stacks.push({id:uid++,x:(st?st.x:60)+40,
                   y:(st?st.y:100)+ARCH_H+70,items:trailing});
    }
  }else{
    const it0=ref.arr[ref.index];
    if(it0&&it0.t==='i'){
      ref.arr.splice(ref.index,1);
      payload={kind:'input',key:it0.key,value:it0.value};
    }else{
      isArch=!!(it0&&it0.t==='r');
      const keepHub=ref.stack&&ref.stack.items===ref.arr&&ref.index===0?ref.stack.hub:undefined;
      payload={kind:'chain',items:ref.arr.splice(ref.index)};
      if(keepHub>1) payload.hub=keepHub;
    }
    if(ref.stack&&ref.stack.items===ref.arr&&ref.arr.length===0)
      stacks=stacks.filter(x=>x!==ref.stack);
  }
  /* the drag must be live before re-rendering: render() decides what is on the
     canvas, and a block in mid-air only counts if the drag state already exists */
  startDrag(payload,ev,p.sx-r.left,p.sy-r.top-(isArch?ARCH_TOP*s:0));
  drag.origin=origin; drag.t0=p.t0; drag.sx=p.sx; drag.sy=p.sy;
  render();
}

function handleTap(p){
  if(p.from!=='sheet') return;
  const ref=p.ref;
  if(ref.type==='input'){ openInputUI(ref.item); return; }
  if(ref.type!=='item'||!ref.stack) return;
  const tapped=ref.arr[ref.index];
  if(tapped&&tapped.t==='i'){ openEditor(tapped); return; }
  if(tapped&&tapped.t==='b'&&tapped.key==='PlaySoundBlock'){ openSoundDialog(tapped); return; }
  if(tapped&&tapped.t==='b'&&tapped.key==='LightBlock'){ openColourDialog(tapped); return; }
  if(tapped&&tapped.t==='b'&&tapped.key==='DisplayBackgroundBlock'){ openBgPicker(tapped); return; }
  if(tapped&&tapped.t==='b'&&tapped.key==='MotorPowerBlock'){ openSpeedPicker(tapped); return; }
  if(tapped&&tapped.t==='b'&&tapped.key==='PlayToneBlock'){ openTonePicker(tapped); return; }
  if(ref.arr!==ref.stack.items||ref.index!==0) return;   /* only the head of a program */
  const it=ref.arr[0];
  if(!it||it.t!=='b') return;
  if(it.key==='StartBlock'){ runStack(ref.stack); }
  /* same path as a real key press, so every block with that letter runs */
  else if(it.key==='StartOnKeyPressBlock'){ triggerKey(it.letter||'A'); }
  else if(it.key==='StartOnButtonPressBlock'){ runStack(ref.stack); }
}
/* ---- editing an input's value ---- */
let editing=null, edBuf='';
const edEl=()=>document.getElementById('editor');
/* a Play Sound block's number is chosen from the list, not typed */
function openInputUI(holder){
  if(holder&&holder.t==='b'&&holder.key==='PlaySoundBlock'){ openSoundDialog(holder); return; }
  if(holder&&holder.t==='b'&&holder.key==='LightBlock'){ openColourDialog(holder); return; }
  if(holder&&holder.t==='b'&&holder.key==='DisplayBackgroundBlock'){ openBgPicker(holder); return; }
  if(holder&&holder.t==='b'&&holder.key==='MotorPowerBlock'){ openSpeedPicker(holder); return; }
  if(holder&&holder.t==='b'&&holder.key==='PlayToneBlock'){ openTonePicker(holder); return; }
  openEditor(holder);
}
function openEditor(holder){
  const key=inputKeyOf(holder);
  if(EDITABLE.indexOf(key)<0) return;      /* random, display and sensor plugs aren't typed */
  editing=holder;
  const isNum=key==='NumberInput';
  edBuf=String(inputValOf(holder)??'');
  document.getElementById('edtitle').textContent=isNum?'Number':'Text';
  document.getElementById('edview').style.display=isNum?'flex':'none';
  document.getElementById('edpad').style.display=isNum?'grid':'none';
  const ti=document.getElementById('edtext');
  ti.style.display=isNum?'none':'block';
  if(isNum) drawPad(); else { ti.value=edBuf; setTimeout(()=>ti.focus(),320); }
  paintView();
  edEl().classList.add('open');
  edEl().classList.remove('armed');
  setTimeout(()=>{ if(editing) edEl().classList.add('armed'); },300);
}
function paintView(){ document.getElementById('edview').textContent=edBuf===''?'0':edBuf; }
function drawPad(){
  const pad=document.getElementById('edpad'); pad.innerHTML='';
  ['1','2','3','4','5','6','7','8','9','.','0','⌫'].forEach(lab=>{
    const b=document.createElement('button'); b.textContent=lab;
    b.onclick=()=>{
      if(lab==='⌫') edBuf=edBuf.slice(0,-1);
      else if(lab==='.'){ if(edBuf.indexOf('.')<0) edBuf=(edBuf||'0')+'.'; }
      else edBuf=(edBuf==='0'?'':edBuf)+lab;
      paintView();
    };
    pad.appendChild(b);
  });
}
function closeEditor(save){
  if(save&&editing){
    const key=inputKeyOf(editing);
    const v=key==='NumberInput'
      ? (edBuf===''?'0':edBuf)
      : document.getElementById('edtext').value;
    setInputVal(editing,v);
  }
  editing=null; edEl().classList.remove('open'); edEl().classList.remove('armed'); render();
}
document.getElementById('edok').onclick=()=>closeEditor(true);
document.getElementById('edcancel').onclick=()=>closeEditor(false);
edEl().onclick=e=>{ if(e.target===edEl()) closeEditor(false); };

/* ---- sound dialog ---- */
/* ---- motor speed picker ---- */
const spEl=()=>document.getElementById('speeds');
let speedTarget=null;
function openSpeedPicker(item){
  speedTarget=item;
  const g=document.getElementById('spgrid'); g.innerHTML='';
  const cur=String(item?item.inputValue:'');
  for(let i=0;i<=10;i++){
    const b=document.createElement('button');
    b.className='sptile'+(cur===String(i)?' chosen':'');
    b.textContent=i;
    b.onclick=()=>chooseSpeed(i);
    g.appendChild(b);
  }
  spEl().classList.add('open'); spEl().classList.remove('armed');
  setTimeout(()=>{ if(spEl().classList.contains('open')) spEl().classList.add('armed'); },300);
}
function chooseSpeed(i){
  if(speedTarget){
    speedTarget.input='NumberInput'; speedTarget.inputValue=String(i);
    log('motor speed '+i+' ('+levelToPower(i)+'%) chosen');
  }
  closeSpeedPicker(); render();
}
function closeSpeedPicker(){
  spEl().classList.remove('open'); spEl().classList.remove('armed'); speedTarget=null;
}
document.getElementById('spclose').onclick=closeSpeedPicker;
spEl().onclick=e=>{ if(e.target===spEl()) closeSpeedPicker(); };

/* ---- piezo tone picker ---- */
const tnEl=()=>document.getElementById('tones');
let toneTarget=null;
const PIEZO_NOTE_NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
function openTonePicker(item){
  toneTarget=item;
  const g=document.getElementById('tngrid'); g.innerHTML='';
  PIEZO_NOTE_NAMES.forEach(n=>{
    const b=document.createElement('button');
    b.className='tntile'+(item&&item.note===n?' chosen':'');
    b.textContent=n;
    b.onclick=()=>{ toneTarget.note=n; log('tone note '+n+' chosen'); closeTonePicker(); render(); };
    g.appendChild(b);
  });
  const oc=document.getElementById('tnoctave');
  oc.value=item?item.octave:4;
  oc.oninput=()=>{
    if(!toneTarget) return;
    toneTarget.octave=Math.max(1,Math.min(6,Math.round(+oc.value)||4));
    render();      /* picking a note re-renders and so autosaves; an octave change must too */
  };
  document.getElementById('tnplay').onclick=()=>{
    const note=(toneTarget&&toneTarget.note)||'A', octave=(toneTarget&&toneTarget.octave)||4;
    PiezoTonePlayer.preview(note,octave);
  };
  tnEl().classList.add('open'); tnEl().classList.remove('armed');
  setTimeout(()=>{ if(tnEl().classList.contains('open')) tnEl().classList.add('armed'); },300);
}
function closeTonePicker(){
  tnEl().classList.remove('open'); tnEl().classList.remove('armed'); toneTarget=null;
}
document.getElementById('tnclose').onclick=closeTonePicker;
tnEl().onclick=e=>{ if(e.target===tnEl()) closeTonePicker(); };

/* ---- background picker ---- */
const bgEl=()=>document.getElementById('backgrounds');
let bgTarget=null;
function openBgPicker(item){
  bgTarget=item;
  const g=document.getElementById('bggrid'); g.innerHTML='';
  const cur=String(item?item.inputValue:'');
  for(let i=0;i<=BG_COUNT;i++){
    const have=i===0||!!BG_THUMBS[String(i)];
    const b=document.createElement('button');
    b.className='bgtile'+(cur===String(i)?' chosen':'')+(have?'':' pending');
    if(i===0) b.innerHTML='<span class="none">no picture</span>';
    else if(have) b.innerHTML='<img src="data:image/webp;base64,'+BG_THUMBS[String(i)]+'" alt="">';
    else b.innerHTML='<span class="none">not loaded yet</span>';
    const n=document.createElement('span'); n.className='num'; n.textContent=i;
    b.appendChild(n);
    if(have) b.onclick=()=>chooseBg(i);
    g.appendChild(b);
  }
  bgEl().classList.add('open'); bgEl().classList.remove('armed');
  setTimeout(()=>{ if(bgEl().classList.contains('open')) bgEl().classList.add('armed'); },300);
}
function chooseBg(i){
  if(bgTarget){
    bgTarget.input='NumberInput'; bgTarget.inputValue=String(i);
    log('background '+i+' chosen');
  }
  closeBgPicker(); render();
}
function closeBgPicker(){
  bgEl().classList.remove('open'); bgEl().classList.remove('armed'); bgTarget=null;
}
document.getElementById('bgclose').onclick=closeBgPicker;
bgEl().onclick=e=>{ if(e.target===bgEl()) closeBgPicker(); };

/* ---- key letter picker ---- */
const ltEl=()=>document.getElementById('letters');
let letterTarget=null;
const KB_ROWS=[['1','2','3','4','5','6','7','8','9','0'],
               ['q','w','e','r','t','y','u','i','o','p'],
               ['a','s','d','f','g','h','j','k','l'],
               ['z','x','c','v','b','n','m']];
let ltShift=true;
function drawLetterKeys(){
  const g=document.getElementById('ltgrid'); g.innerHTML='';
  const cur=letterTarget?(letterTarget.letter||'A'):null;
  KB_ROWS.forEach((row,ri)=>{
    const r=document.createElement('div'); r.className='krow';
    if(ri===3){
      const sh=document.createElement('button');
      sh.className='kkey wide'+(ltShift?' on':'');
      sh.textContent='Shift';
      sh.onclick=()=>{ ltShift=!ltShift; drawLetterKeys(); };
      r.appendChild(sh);
    }
    row.forEach(ch=>{
      const label = ri===0 ? ch : (ltShift?ch.toUpperCase():ch);
      const b=document.createElement('button');
      b.className='kkey'+(label===cur?' chosen':'');
      b.textContent=label;
      b.onclick=()=>{ letterTarget.letter=label; log('start on key "'+label+'"');
                      closeLetterPicker(); render(); };
      r.appendChild(b);
    });
    g.appendChild(r);
  });
}
function openLetterPicker(item){
  letterTarget=item;
  const cur=item.letter||'A';
  ltShift = !/[a-z]/.test(cur);        /* open in the case already chosen */
  drawLetterKeys();
  ltEl().classList.add('open'); ltEl().classList.remove('armed');
  setTimeout(()=>{ if(ltEl().classList.contains('open')) ltEl().classList.add('armed'); },300);
}
function closeLetterPicker(){
  ltEl().classList.remove('open'); ltEl().classList.remove('armed'); letterTarget=null;
}
document.getElementById('ltclose').onclick=closeLetterPicker;
ltEl().onclick=e=>{ if(e.target===ltEl()) closeLetterPicker(); };

/* ---- colour picker ---- */
/* approximations of what the hub shows; the bulb button proves the real thing */
const LED_HEX=['#7c8892','#ff4fa3','#9b30d9','#1e54d6','#2fa8e8','#17c0b0',
               '#2fbf3f','#ffd21e','#ff8c1a','#e8322a','#ffffff'];
const colEl=()=>document.getElementById('colours');
let colourTarget=null;

function buildColourList(){
  const g=document.getElementById('colgrid'); g.innerHTML='';
  const current=colourTarget?String(colourTarget.inputValue):null;
  for(let i=0;i<=10;i++){
    const d=document.createElement('div');
    d.className='srow'+(current===String(i)&&!(colourTarget&&colourTarget.customRGB)?' chosen':'');
    const pick=document.createElement('button'); pick.className='pick';
    pick.innerHTML='<b>'+i+'</b><span class="swatch'+(i===0?' off':'')+'" style="'+
      (i===0?'':'background:'+LED_HEX[i])+'"></span>'+LED_NAMES[i];
    pick.onclick=()=>chooseColour(i);
    const prev=document.createElement('button'); prev.className='prev';
    prev.title='Try it on the hub';
    prev.innerHTML='<svg viewBox="0 0 24 24"><path d="M9 21h6v-1H9v1zm3-19a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>';
    prev.onclick=e=>{ e.stopPropagation(); ledSet(i); };
    d.appendChild(pick); d.appendChild(prev); g.appendChild(d);
  }
  const custom=document.createElement('div');
  custom.className='srow'+(colourTarget&&colourTarget.customRGB?' chosen':'');
  const pick=document.createElement('button'); pick.className='pick';
  const rgb=colourTarget&&colourTarget.customRGB;
  pick.innerHTML='<b>—</b><span class="swatch" style="background:rgb('+
    (rgb?rgb.r+','+rgb.g+','+rgb.b:'0,255,255')+')"></span>Custom…';
  pick.onclick=()=>openRgbSliders();
  custom.appendChild(pick); g.appendChild(custom);
}
function openRgbSliders(){
  const rgb=(colourTarget&&colourTarget.customRGB)||{r:0,g:255,b:255};
  const r=document.getElementById('rgbr'), gg=document.getElementById('rgbg'), b=document.getElementById('rgbb');
  r.value=rgb.r; gg.value=rgb.g; b.value=rgb.b;
  document.getElementById('rgbrval').textContent=rgb.r;
  document.getElementById('rgbgval').textContent=rgb.g;
  document.getElementById('rgbbval').textContent=rgb.b;
  document.getElementById('rgbsliders').style.display='block';
}
['rgbr','rgbg','rgbb'].forEach(id=>{
  document.getElementById(id).oninput=e=>{
    document.getElementById(id+'val').textContent=e.target.value;
  };
});
document.getElementById('rgbapply').onclick=()=>{
  if(colourTarget){
    colourTarget.customRGB={
      r:+document.getElementById('rgbr').value,
      g:+document.getElementById('rgbg').value,
      b:+document.getElementById('rgbb').value
    };
    colourTarget.input='NumberInput'; colourTarget.inputValue='RGB';
    log('custom colour rgb('+colourTarget.customRGB.r+','+colourTarget.customRGB.g+','+
        colourTarget.customRGB.b+') chosen');
  }
  closeColourDialog(); render();
};
function chooseColour(i){
  if(colourTarget){
    colourTarget.input='NumberInput';
    colourTarget.inputValue=String(i);
    delete colourTarget.customRGB;
    log('colour '+i+' ('+LED_NAMES[i]+') chosen');
  }
  closeColourDialog(); render();
}
function closeColourDialog(){
  colEl().classList.remove('open'); colEl().classList.remove('armed'); colourTarget=null;
}
function openColourDialog(item){
  colourTarget=item||null;
  document.getElementById('rgbsliders').style.display='none';
  buildColourList();
  colEl().classList.add('open'); colEl().classList.remove('armed');
  setTimeout(()=>{ if(colEl().classList.contains('open')) colEl().classList.add('armed'); },300);
}
document.getElementById('colclose').onclick=closeColourDialog;
colEl().onclick=e=>{ if(e.target===colEl()) closeColourDialog(); };

const sndEl=()=>document.getElementById('sounds');
let soundTarget=null;          /* the Play Sound block that opened the list */

function buildSoundList(){
  const g=document.getElementById('sndgrid'); g.innerHTML='';
  const current=soundTarget?String(soundTarget.inputValue):null;
  const row=(i,label,note)=>{
    const d=document.createElement('div');
    d.className='srow'+(current===String(i)?' chosen':'');
    const pick=document.createElement('button'); pick.className='pick';
    pick.innerHTML='<b>'+i+'</b>'+label+(note||'');
    pick.onclick=()=>chooseSound(i);
    const prev=document.createElement('button'); prev.className='prev';
    prev.title='Listen without choosing';
    prev.innerHTML='<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>';
    prev.onclick=e=>{ e.stopPropagation(); playSound(i); };
    d.appendChild(pick); d.appendChild(prev); g.appendChild(d);
  };
  row(0,'own recording', customSound?'':' <i>— none yet</i>');
  for(let i=1;i<=SOUND_NAMES.length;i++) row(i,soundName(i));
}
function chooseSound(i){
  if(soundTarget){
    soundTarget.input='NumberInput';      /* re-attach if the input was pulled off */
    soundTarget.inputValue=String(i);
    log('sound '+i+' ('+soundName(i)+') chosen');
  }
  closeSoundDialog();
  render();
}
function closeSoundDialog(){
  stopRecording();
  sndEl().classList.remove('open'); sndEl().classList.remove('armed');
  soundTarget=null;
}
function openSoundDialog(item){
  soundTarget=item||null;
  buildSoundList();
  paintSoundDialog();
  sndEl().classList.add('open'); sndEl().classList.remove('armed');
  setTimeout(()=>{ if(sndEl().classList.contains('open')) sndEl().classList.add('armed'); },300);
}
function paintSoundDialog(){
  const st=document.getElementById('sndstate');
  if(!st) return;
  st.textContent = recState==='recording' ? 'Recording… tap Stop when finished.'
                 : recState==='saving'    ? 'Saving…'
                 : customSound            ? 'Your sound: '+customSound.duration.toFixed(1)+'s'
                 : 'No recording yet.';
  document.getElementById('sndrec').disabled  = recState!=='idle';
  document.getElementById('sndstop').disabled = recState!=='recording';
  document.getElementById('sndrec').className = recState==='recording'?'rec':'';
  if(sndEl().classList.contains('open')) buildSoundList();   /* refresh row 0 after recording */
}
document.getElementById('sndrec').onclick=startRecording;
document.getElementById('sndstop').onclick=stopRecording;
document.getElementById('sndclose').onclick=closeSoundDialog;
sndEl().onclick=e=>{ if(e.target===sndEl()) closeSoundDialog(); };

function keyPressAnim(el){
  if(!el) return;
  el.classList.add('keypress','down');
  setTimeout(()=>el.classList.remove('down'),130);
  setTimeout(()=>el.classList.remove('keypress'),420);
}

const TRAY_LIFT=12;   /* how far up you must swipe to pull a block out of the tray */
/* Android's own touch slop is around 8 CSS px, so 6 is too tight for a finger:
   a tap with any roll in it became a drag and the block just snapped back. */
const slopFor=p => p.pt==='touch' ? 12 : 6;
addEventListener('pointermove',ev=>{
  if(ev.pointerType==='touch'&&touchPts.has(ev.pointerId)){
    touchPts.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});
    if(pinch&&touchPts.size>=2){
      applyZoom(pinch.cu0*(touchDist()/pinch.dist));
      ev.preventDefault();
      return;
    }
  }
  if(marqueeMatches(ev)){
    const pt=toSheet(ev.clientX,ev.clientY);
    marquee.cx=pt.x; marquee.cy=pt.y;
    if(!marquee.moved&&Math.hypot(ev.clientX-marquee.scx,ev.clientY-marquee.scy)>=4) marquee.moved=true;
    if(marquee.moved){
      const r=marqueeRect(marquee);
      selbox.style.display='block';
      selbox.style.left=r.x+'px'; selbox.style.top=r.y+'px';
      selbox.style.width=r.w+'px'; selbox.style.height=r.h+'px';
      updateSelectionFromRect(r);
    }
    ev.preventDefault();
    return;
  }
  if(panDrag){
    const stage=stageEl();
    stage.scrollLeft=panDrag.left-(ev.clientX-panDrag.sx);
    stage.scrollTop =panDrag.top -(ev.clientY-panDrag.sy);
    return;
  }
  if(pending&&!drag){
    const dx=ev.clientX-pending.sx, dy=ev.clientY-pending.sy, slop=slopFor(pending);
    if(pending.from==='tray'&&pending.pt==='touch'){
      /* touch only: a sideways swipe must reach the tray as a scroll, so the
         block is only lifted once the finger moves upward. A mouse has no
         competing scroll gesture here, so it uses the plain radial check below. */
      if(Math.abs(dx)>Math.abs(dy)){
        if(Math.abs(dx)>slop) pending=null;
        return;
      }
      if(dy>-TRAY_LIFT) return;             /* not lifted far enough yet */
      beginDrag(ev);
    }else{
      if(Math.hypot(dx,dy)<slop) return;
      beginDrag(ev);
    }
  }
  if(!drag) return;
  lastX=ev.clientX;lastY=ev.clientY;
  moveGhost(ev.clientX,ev.clientY);
  const tr=document.getElementById('tray').getBoundingClientRect();
  const overTray=ev.clientY>=tr.top;
  document.getElementById('tray').classList.toggle('over',overTray);
  showIndicator(overTray?null:bestAnchor());
});

function finishDrag(cx,cy){
  let tapped=null;
  const tr=document.getElementById('tray').getBoundingClientRect();
  const overTray=cy>=tr.top;
  const a=overTray?null:bestAnchor();
  if(!overTray){
    if(a&&drag.payload.kind==='input'){
      const oldKey=a.item.input, oldVal=a.item.inputValue;
      a.item.input=drag.payload.key; a.item.inputValue=drag.payload.value;
      delete a.item.customRGB;    /* the new input wins — see beginDrag() */
      if(oldKey&&oldKey!==drag.payload.key||(oldKey&&drag.origin!==a.item)){
        /* the one that was here falls out and stays on the canvas, value intact */
        const s=scale(), m=S[oldKey];
        const base={x:a.x-m.w*s/2, y:a.y-OVER*s};
        const spot=findFreeSpot(base, m.w*s, m.h*s, s);
        const item={t:'i',key:oldKey,value:oldVal};
        stacks.push({id:uid++, x:spot.x/s, y:spot.y/s, items:[item]});
        ejectAnim={item, dx:base.x-spot.x, dy:base.y-spot.y};
        log((oldVal!==undefined?'"'+oldVal+'" ':'')+'input pushed out of the socket');
      }
      /* picked up and put straight back, quickly and barely moved: that was a tap */
      if(drag.origin===a.item && Date.now()-drag.t0<400 &&
         Math.hypot(cx-drag.sx,cy-drag.sy)<28) tapped=a.item;
    }
    else if(a&&wrapsAt(drag.payload,a)){
      const loop=drag.payload.items[0];
      loop.children=a.arr.splice(a.index);   /* everything from here on moves inside */
      a.arr.push(loop);
    }
    else if(a) a.arr.splice(a.index,0,...drag.payload.items);
    else{
      const p=toSheet(cx-drag.grabX,cy-drag.grabY);
      const items=drag.payload.kind==='input'
        ? [{t:'i',key:drag.payload.key,value:drag.payload.value}]
        : drag.payload.items;
      const sc=scale();
      const st={id:uid++,x:Math.max(10,p.x/sc),y:Math.max(10+ARCH_TOP,p.y/sc),items};
      if(drag.payload.hub>1) st.hub=drag.payload.hub;
      stacks.push(st);
    }
  }
  ghost.style.display='none';ghost.innerHTML='';
  caret.style.display=ring.style.display=band.style.display='none';
  document.getElementById('tray').classList.remove('over');
  drag=null;pending=null;render();
  if(tapped) openInputUI(tapped);
}
addEventListener('pointerup',ev=>{
  if(ev.pointerType==='touch'){ touchPts.delete(ev.pointerId); if(touchPts.size<2) pinch=null; }
  if(marqueeMatches(ev)){
    const m=marquee; marquee=null;
    selbox.style.display='none';
    let r;
    if(m.moved){
      const pt=toSheet(ev.clientX,ev.clientY);
      m.cx=pt.x; m.cy=pt.y;
      r=marqueeRect(m);
    }else{
      r={x:m.sx,y:m.sy,w:0,h:0};
    }
    updateSelectionFromRect(r);
    return;
  }
  if(panDrag){ panDrag=null; stageEl().classList.remove('panning'); return; }
  if(pending&&!drag){
    const p=pending;pending=null;clearHold(p);
    if(!p.consumed) handleTap(p);
    return;
  }
  if(!drag){clearHold(pending);pending=null;return;}
  finishDrag(ev.clientX,ev.clientY);
});
/* the browser claiming the gesture as a scroll cancels the pointer */
addEventListener('pointercancel',ev=>{
  if(ev.pointerType==='touch'){ touchPts.delete(ev.pointerId); if(touchPts.size<2) pinch=null; }
  if(marqueeMatches(ev)){
    marquee=null;
    selbox.style.display='none';
    paintSelection();
    return;
  }
  if(panDrag){ panDrag=null; stageEl().classList.remove('panning'); }
  clearHold(pending);
  if(!drag){pending=null;return;}
  finishDrag(lastX,lastY);
});

/* ---- zoom ---- */
let cu=118;
function applyZoom(newCu){
  cu=Math.max(70,Math.min(190,Math.round(newCu)));
  document.documentElement.style.setProperty('--cu',cu);
  render();
}
function setZoom(delta){ applyZoom(cu+delta); }
zin.onclick =()=>setZoom(16);
zout.onclick=()=>setZoom(-16);
selbtn.onclick=()=>setSelectMode(!selectMode);
document.getElementById('seldup').onclick=duplicateSelected;
document.getElementById('seldel').onclick=deleteSelected;
stageEl().addEventListener('scroll',()=>{
  if(selectedItems.size>0&&!marquee) positionSelectionBar();
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(selectMode||selectedItems.size>0)){
    setSelectMode(false);
    return;
  }
  if((e.key==='Delete'||e.key==='Backspace')&&selectedItems.size>0){
    const t=e.target;
    if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA')) return;
    if(document.querySelector('#editor.open,#saveas.open,#sounds.open,#speeds.open,#tones.open,#backgrounds.open,#letters.open,#colours.open,#openlist.open,#recipepick.open')) return;
    e.preventDefault();
    deleteSelected();
  }
});
/* the canvas is bigger than the viewport in every direction, so a plain wheel
   would otherwise just scroll it — zoom is more useful there, and dragging
   blank canvas (see panDrag above) already covers panning with a mouse */
stageEl().addEventListener('wheel',ev=>{
  ev.preventDefault();
  setZoom(ev.deltaY<0?16:-16);
},{passive:false});
addEventListener('resize',()=>{drawTray();paintDisplay();});
const APP_VERSION='1.1.0';
splashVersion.textContent=versionTag.textContent='v'+APP_VERSION;
addEventListener('load',()=>setTimeout(()=>splash.classList.add('gone'),900));
/* Browser check: without Web Bluetooth (Firefox, Safari, iOS) a hub can't be
   reached, so show the Browser Not Supported page. The packaged Android app
   gets Web Bluetooth from js/ble/capacitor-ble-shim.js, so it is never gated. */
const nativeApp=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());
const hasWebBluetooth=!!(navigator.bluetooth&&typeof navigator.bluetooth.requestDevice==='function');
const unsupportedEl=document.getElementById('unsupported');
unsupportedEl.hidden=nativeApp||hasWebBluetooth;
document.getElementById('stilltry').onclick=()=>{unsupportedEl.hidden=true;};
document.getElementById('stop').onclick=stopAll;

/* ---- save as / open ---- */
let bannerTimer=null;
function flashBanner(msg,ms=3000){
  const el=document.getElementById('banner');
  if(el.dataset.orig===undefined) el.dataset.orig=el.textContent;
  el.textContent=msg;
  clearTimeout(bannerTimer);
  bannerTimer=setTimeout(()=>{ el.textContent=el.dataset.orig; },ms);
}
function defaultProgramName(){
  const d=new Date(),pad=n=>String(n).padStart(2,'0');
  return `wedo-program-${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
function openSaveAsDialog(){
  const el=document.getElementById('saveas');
  document.getElementById('saname').value=defaultProgramName();
  el.classList.add('open');
  setTimeout(()=>{ if(el.classList.contains('open')) el.classList.add('armed'); },300);
}
function closeSaveAsDialog(){
  const el=document.getElementById('saveas');
  el.classList.remove('open'); el.classList.remove('armed');
}
function downloadText(filename,text){
  const blob=new Blob([text],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download=filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
/* On the web this always downloads via a Blob <a> — real browsers handle
   that natively. Inside the packaged Android app, plain WebView has no
   handler for it at all (the click silently does nothing, no file is ever
   written), so js/native/capacitor-file-shim.js's NativeProgramStorage
   takes over there instead — see docs/android-apk-build.md. */
async function confirmSaveAs(){
  let name=document.getElementById('saname').value.trim()||defaultProgramName();
  if(!/\.wedo\.json$/i.test(name)) name+='.wedo.json';
  const text=serializeProgram();
  if(window.NativeProgramStorage&&window.NativeProgramStorage.available){
    try{ await window.NativeProgramStorage.save(name,text); flashBanner('Saved "'+name+'"'); }
    catch(e){ flashBanner('Could not save: '+e.message); }
  }else{
    downloadText(name,text);
  }
  closeSaveAsDialog();
}
function openProgramText(text,label){
  try{
    applyProgram(JSON.parse(text));
    persistProgram();render();
    flashBanner('Opened "'+label+'"');
  }catch(e){
    flashBanner('Could not open that file: '+e.message);
  }
}
function handleOpenFile(file){
  const reader=new FileReader();
  reader.onload=()=>openProgramText(reader.result,file.name);
  reader.onerror=()=>flashBanner('Could not read that file.');
  reader.readAsText(file);
}

/* ---- native "Open" list — app-private storage isn't visible to the OS
   file picker, so the packaged app gets a small in-app list instead of the
   <input type=file> flow used on the web ---- */
function openListEl(){ return document.getElementById('openlist'); }
async function buildOpenList(){
  const g=document.getElementById('olgrid'); g.innerHTML='';
  const names=await window.NativeProgramStorage.list();
  if(!names.length){
    const p=document.createElement('div'); p.id='olempty';
    p.textContent='No saved programs yet.';
    g.appendChild(p); return;
  }
  names.forEach(name=>{
    const row=document.createElement('div'); row.className='orow';
    const pick=document.createElement('button'); pick.className='pick';
    pick.textContent=name;
    pick.onclick=async()=>{
      closeOpenListDialog();
      try{ openProgramText(await window.NativeProgramStorage.load(name),name); }
      catch(e){ flashBanner('Could not open that file: '+e.message); }
    };
    const del=document.createElement('button'); del.className='del'; del.title='Delete';
    del.innerHTML='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
    del.onclick=async e=>{
      e.stopPropagation();
      try{ await window.NativeProgramStorage.remove(name); }catch(err){}
      buildOpenList();
    };
    row.appendChild(pick); row.appendChild(del); g.appendChild(row);
  });
}
function openOpenListDialog(){
  const el=openListEl();
  buildOpenList();
  el.classList.add('open');
  setTimeout(()=>{ if(el.classList.contains('open')) el.classList.add('armed'); },300);
}
function closeOpenListDialog(){
  const el=openListEl();
  el.classList.remove('open'); el.classList.remove('armed');
}

document.getElementById('saveasbtn').onclick=openSaveAsDialog;
document.getElementById('sacancel').onclick=closeSaveAsDialog;
document.getElementById('saok').onclick=confirmSaveAs;
/* ---- Open > Recipe: list + preview of the ready-made programs embedded in data/recipes.js ---- */
const rpEl=document.getElementById('recipepick'),rpList=document.getElementById('rplist'),
      rpSearch=document.getElementById('rpsearch'),rpOpenBtn=document.getElementById('rpopen');
let rpSelected=null;
const rpHw=new Set();   /* hardware filter buttons currently pressed */
const rpRecipes=()=>(window.WEDO_DATA&&WEDO_DATA.recipes)||[];
function rpShow(r){
  rpSelected=r;
  rpList.querySelectorAll('.rprow').forEach(b=>{
    const on=!!r&&b.dataset.id===r.id; b.classList.toggle('sel',on); b.setAttribute('aria-selected',on);
  });
  rpOpenBtn.disabled=!r;
  const mdl=document.getElementById('rpmodel');
  mdl.hidden=!r||!r.model; mdl.onerror=()=>{ mdl.hidden=true; };
  if(r&&r.model) mdl.src=r.model; else mdl.removeAttribute('src');
  const img=document.getElementById('rpimg');
  img.hidden=!r||!r.image; img.onerror=()=>{ img.hidden=true; };
  if(r&&r.image) img.src=r.image; else img.removeAttribute('src');
  document.getElementById('rptitle').textContent=r?r.title:'';
  document.getElementById('rpdesc').textContent=r?r.description:'';
  const by=document.getElementById('rpby'); by.textContent=r?'By '+r.author:'';
  if(r&&r.source){
    const a=document.createElement('a'); a.href=r.source; a.target='_blank'; a.rel='noopener'; a.textContent='Source';
    by.append(' · ',a);
  }
  const needs=document.getElementById('rpneeds'); needs.textContent='';
  if(r){
    r.needs.forEach(n=>{ const c=document.createElement('span'); c.className='need'; c.textContent='Needs '+n; needs.appendChild(c); });
    r.tags.forEach(n=>{ const c=document.createElement('span'); c.textContent=n; needs.appendChild(c); });
  }
}
function rpFilter(){
  const q=rpSearch.value.trim().toLowerCase();
  const hit=rpRecipes().filter(r=>[...rpHw].every(h=>r.needs.includes(h))).filter(r=>!q||[r.title,r.description,r.author,...r.tags,...r.needs].join(' ').toLowerCase().includes(q));
  rpList.textContent='';
  hit.forEach(r=>{
    const b=document.createElement('button'); b.className='rprow'; b.dataset.id=r.id; b.setAttribute('role','option');
    if(r.model){ const t=document.createElement('img'); t.className='rpthumb'; t.src=r.model; t.alt=''; t.loading='lazy'; b.appendChild(t); }
    const tx=document.createElement('span'); tx.className='rptxt'; tx.append(r.title);
    const i=document.createElement('i'); i.textContent=r.blocks+' blocks'; tx.appendChild(i); b.appendChild(tx);
    b.onclick=()=>rpShow(r); rpList.appendChild(b);
  });
  document.getElementById('rpempty').hidden=hit.length>0;
  rpShow(hit.includes(rpSelected)?rpSelected:hit[0]||null);
}
function rpBuildFilter(){
  const n={}; rpRecipes().forEach(r=>r.needs.forEach(h=>{ if(!/ model$/.test(h)) n[h]=(n[h]||0)+1; }));  /* hardware only, not "LEGO X model" */
  const box=document.getElementById('rpfilter'); box.textContent='';
  Object.keys(n).sort((a,b)=>n[b]-n[a]).forEach(h=>{
    const b=document.createElement('button'); b.dataset.hw=h; b.textContent=h; b.setAttribute('aria-pressed','false');
    b.onclick=()=>{
      if(rpHw.has(h)) rpHw.delete(h); else rpHw.add(h);
      b.setAttribute('aria-pressed',rpHw.has(h)); rpFilter();
    };
    box.appendChild(b);
  });
}
function openRecipePicker(){
  if(!rpRecipes().length){ flashBanner('No recipes are bundled in this build.'); return; }
  rpSearch.value=''; rpSelected=null; rpHw.clear(); rpBuildFilter(); rpFilter();
  rpEl.classList.add('open');
  setTimeout(()=>{ if(rpEl.classList.contains('open')) rpEl.classList.add('armed'); },300);
}
function closeRecipePicker(){ rpEl.classList.remove('open','armed'); }
rpSearch.oninput=rpFilter;
document.getElementById('rpcancel').onclick=closeRecipePicker;
rpOpenBtn.onclick=()=>{
  if(!rpSelected) return;
  const r=rpSelected; closeRecipePicker();
  openProgramText(JSON.stringify(r.program),r.title);   /* via text so the embedded copy is never mutated */
};
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&rpEl.classList.contains('open')) closeRecipePicker(); });

function openFromDevice(){
  if(window.NativeProgramStorage&&window.NativeProgramStorage.available) openOpenListDialog();
  else document.getElementById('openfile').click();
}
/* ---- Open menu: "Device" (the original Open) or "Recipe" ---- */
const openMenu=document.getElementById('openmenu'),openBtn=document.getElementById('openbtn');
function setOpenMenu(open){
  openMenu.classList.toggle('open',open);
  openBtn.setAttribute('aria-expanded',open?'true':'false');
  if(open) openMenu.querySelector('[role=menuitem]').focus();
}
openBtn.onclick=()=>setOpenMenu(!openMenu.classList.contains('open'));
document.getElementById('openfromdevice').onclick=()=>{ setOpenMenu(false); openFromDevice(); };
document.getElementById('openfromrecipe').onclick=()=>{ setOpenMenu(false); openRecipePicker(); };
document.addEventListener('pointerdown',e=>{
  if(openMenu.classList.contains('open')&&!openMenu.contains(e.target)&&!openBtn.contains(e.target)) setOpenMenu(false);
});
document.addEventListener('keydown',e=>{
  if(!openMenu.classList.contains('open')) return;
  if(e.key==='Escape'){ setOpenMenu(false); openBtn.focus(); }
  else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    const it=[...openMenu.querySelectorAll('[role=menuitem]')],i=it.indexOf(document.activeElement);
    it[(i+(e.key==='ArrowDown'?1:it.length-1))%it.length].focus(); e.preventDefault();
  }
});
document.getElementById('olclose').onclick=closeOpenListDialog;
document.getElementById('openfile').onchange=e=>{
  const file=e.target.files[0];
  e.target.value='';   /* so choosing the same file again still fires 'change' */
  if(file) handleOpenFile(file);
};

/* Boot calls (restoreProgram/restoreCustomSound/drawTray/render) live at the
   bottom of this file so every const/let binding (including hubs/hubOrder) is
   initialized before the first render(). */


/* ================= Stage 2: Bluetooth ================= */
const HUB_SERVICE='00001523-1212-efde-1523-785feabcd123';
const IO_SERVICE ='00004f0e-1212-efde-1523-785feabcd123';
const C_NAME='00001524-1212-efde-1523-785feabcd123';
const C_ATTACHED='00001527-1212-efde-1523-785feabcd123';
const C_OFF='0000152b-1212-efde-1523-785feabcd123'; // "turn off hub": write 0x00 (verified on a hub 2026-10-13)
const C_INPUT   ='00001563-1212-efde-1523-785feabcd123';
const C_OUTPUT  ='00001565-1212-efde-1523-785feabcd123';
const C_SENSOR  ='00001560-1212-efde-1523-785feabcd123';
const listEl=document.getElementById('list'),diagEl=document.getElementById('diag'),
      hintEl=document.getElementById('hint'),refreshBtn=document.getElementById('refresh');
const MAX_HUBS=3;
const hubs=new Map();let hubOrder=[],scanning=null,busy=false,connectTimeoutMs=15000;
function connectedHubs(){
  const out=[], seen=new Set();
  hubOrder.forEach(id=>{
    const h=hubs.get(id);
    if(h&&h.connected&&!seen.has(id)){ seen.add(id); out.push(h); }
  });
  hubs.forEach((h,id)=>{
    if(h&&h.connected&&!seen.has(id)){ seen.add(id); out.push(h); }
  });
  return out;
}
const connectedHub=()=>connectedHubs()[0];
function hubSlot(h){
  if(!h||!h.connected) return 0;
  const idx=connectedHubs().indexOf(h);
  return idx>=0?idx+1:0;
}
function hubForSlot(slot){
  return slot>=1?connectedHubs()[slot-1]:undefined;
}
let lastMultiHub=false;
function reorderHubSlot(fromIdx,toIdx){
  const list=connectedHubs();
  const ids=list.map(x=>x.device&&x.device.id).filter(Boolean);
  if(fromIdx<0||fromIdx>=ids.length||toIdx<0||toIdx>=ids.length||fromIdx===toIdx) return;
  const [moved]=ids.splice(fromIdx,1);
  ids.splice(toIdx,0,moved);
  hubOrder=ids;
  syncRememberedHubs();
  renderHubs();setHubWidget();renderPorts();render();
}
function moveHubSlot(h,delta){
  const list=connectedHubs();
  const i=list.indexOf(h);
  if(i<0) return;
  reorderHubSlot(i,i+delta);
}
const ICON_REFRESH='<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>';
const ICON_ADD='<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
let hubDrag=null;
function clearHubDropMarks(){
  listEl.querySelectorAll('.row.drop-before,.row.drop-after,.row.dragging').forEach(el=>{
    el.classList.remove('drop-before','drop-after','dragging');
  });
}
function hubDropIndex(clientY){
  const rows=[...listEl.querySelectorAll('.row.connected')];
  if(!rows.length) return -1;
  for(let i=0;i<rows.length;i++){
    const rect=rows[i].getBoundingClientRect();
    if(clientY<=rect.top+rect.height/2) return i;
  }
  return rows.length-1;
}
function setHint(text,auto=false){
  hintEl.textContent=text;
  if(auto) hintEl.dataset.auto='1';
  else delete hintEl.dataset.auto;
}
addEventListener('pointermove',ev=>{
  if(!hubDrag||ev.pointerId!==hubDrag.pointerId) return;
  if(!hubDrag.active){
    if(Math.abs(ev.clientY-hubDrag.startY)<6) return;
    hubDrag.active=true;
    hubDrag.row.classList.add('dragging');
  }
  const rows=[...listEl.querySelectorAll('.row.connected')];
  rows.forEach(el=>el.classList.remove('drop-before','drop-after'));
  const toIdx=hubDropIndex(ev.clientY);
  hubDrag.toIdx=toIdx;
  if(toIdx>=0&&toIdx!==hubDrag.fromIdx&&rows[toIdx]){
    rows[toIdx].classList.add(toIdx<hubDrag.fromIdx?'drop-before':'drop-after');
  }
});
function finishHubDrag(ev,commit){
  if(!hubDrag||ev.pointerId!==hubDrag.pointerId) return;
  const d=hubDrag; hubDrag=null;
  clearHubDropMarks();
  if(commit&&d.active&&d.toIdx>=0&&d.toIdx!==d.fromIdx){
    reorderHubSlot(d.fromIdx,d.toIdx);
  }
}
addEventListener('pointerup',ev=>finishHubDrag(ev,true));
addEventListener('pointercancel',ev=>finishHubDrag(ev,false));
const logLines=[];

/* ---- remembering & auto-reconnecting to up to MAX_HUBS hubs ---- */
const LAST_HUB_KEY='wedo:lastHub';
const LAST_HUBS_KEY='wedo:lastHubs';
function loadRememberedHubs(){
  try{
    const rawList=localStorage.getItem(LAST_HUBS_KEY);
    if(rawList){
      const arr=JSON.parse(rawList);
      if(Array.isArray(arr)){
        const clean=arr.filter(x=>x&&x.id).slice(0,MAX_HUBS).map(x=>({id:x.id,name:x.name}));
        if(clean.length) return clean;
      }
    }
  }catch(e){}
  try{
    const raw=localStorage.getItem(LAST_HUB_KEY);
    if(raw){
      const one=JSON.parse(raw);
      if(one&&one.id) return [{id:one.id,name:one.name}];
    }
  }catch(e){}
  return [];
}
function saveRememberedHubs(list){
  const clean=Array.isArray(list)?list.filter(x=>x&&x.id).slice(0,MAX_HUBS).map(x=>({id:x.id,name:x.name})):[];
  try{
    if(clean.length===0){
      localStorage.removeItem(LAST_HUBS_KEY);
      localStorage.removeItem(LAST_HUB_KEY);
    }else{
      localStorage.setItem(LAST_HUBS_KEY,JSON.stringify(clean));
      localStorage.setItem(LAST_HUB_KEY,JSON.stringify(clean[0]));
    }
  }catch(e){}
}
function syncRememberedHubs(){
  const list=connectedHubs().filter(h=>h.device&&h.device.id)
    .map(h=>({id:h.device.id,name:h.name}));
  if(list.length) saveRememberedHubs(list);
}
function rememberLastHub(id,name){
  try{ localStorage.setItem(LAST_HUB_KEY,JSON.stringify({id,name})); }catch(e){}
  try{
    const prev=loadRememberedHubs().filter(x=>x.id!==id);
    prev.unshift({id,name});
    localStorage.setItem(LAST_HUBS_KEY,JSON.stringify(prev.slice(0,MAX_HUBS)));
  }catch(e){}
}
/* the actual GATT connect (device.gatt.connect(), services, characteristics)
   needs a real browser and real hardware to verify — this only handles
   finding the remembered device and retrying the connect attempt, so it's
   testable with fakes standing in for getDevices/connect/isConnected */
async function attemptAutoReconnect({getDevices,connect,isConnected,lastId,
                                      retries=10,delayMs=3000,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
  if(!lastId) return false;
  const devices=await getDevices();
  const device=devices.find(d=>d.id===lastId);
  if(!device) return false;
  for(let i=0;i<retries;i++){
    await connect(device);
    if(isConnected()) return true;
    if(i<retries-1) await wait(delayMs);
  }
  return false;
}
async function autoReconnect(){
  try{
    const cap=capabilities();
    if(!cap.secure){ log('auto-reconnect skipped: not a secure context'); return; }
    if(!cap.bt){ log('auto-reconnect skipped: Web Bluetooth not available'); return; }
    if(!navigator.bluetooth.getDevices){ log('auto-reconnect skipped: getDevices() not supported by this browser'); return; }
    const saved=loadRememberedHubs();
    if(!saved.length){ log('auto-reconnect: no remembered Smarthub'); return; }
    for(const item of saved.slice(0,MAX_HUBS)){
      if(connectedHubs().length>=MAX_HUBS) break;
      const existing=hubs.get(item.id);
      if(existing&&existing.connected) continue;
      log('auto-reconnect: looking for '+(item.name||item.id)+'…');
      if(connectedHubs().length===0){
        document.getElementById('hub').querySelector('.state').textContent=
          'Reconnecting'+(item.name?' to '+item.name:'')+'…';
      }
      const ok=await attemptAutoReconnect({
        getDevices:()=>navigator.bluetooth.getDevices(),
        connect,
        isConnected:()=>!!(hubs.get(item.id)&&hubs.get(item.id).connected),
        lastId:item.id,
      });
      if(!ok) log('auto-reconnect: gave up on '+(item.name||item.id)+' — not found or not reachable');
    }
    setHubWidget();
  }catch(e){ log('auto-reconnect error: '+e.message); }
}
function log(m){
  const line=new Date().toLocaleTimeString()+'  '+m;
  logLines.push(line);
  const d=document.createElement('div');d.className='l';
  d.textContent=line;diagEl.appendChild(d);diagEl.scrollTop=diagEl.scrollHeight;
}
function envText(){
  return 'Secure context: '+isSecureContext+
       '\nWeb Bluetooth: '+(!!navigator.bluetooth)+
       '\nLive scanning: '+!!(navigator.bluetooth&&navigator.bluetooth.requestLEScan)+
       '\nOrigin: '+location.origin+
       '\nUser agent: '+navigator.userAgent;
}
async function copyLog(){
  const text=envText()+'\n\n'+logLines.join('\n');
  const btn=document.getElementById('copylog');
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
    else{
      const ta=document.createElement('textarea');
      ta.value=text;ta.style.cssText='position:fixed;top:-1000px';
      document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();
    }
    btn.textContent='Copied';
  }catch(e){ btn.textContent='Press and hold to select'; }
  setTimeout(()=>btn.textContent='Copy',1600);
}
function capabilities(){
  const secure=isSecureContext,bt=!!navigator.bluetooth,
        scan=!!(navigator.bluetooth&&navigator.bluetooth.requestLEScan);
  const head=document.createElement('div');
  head.innerHTML='<b>Environment</b><br>Secure context: '+(secure?'yes':'NO \u2014 Bluetooth blocked')+
    '<br>Web Bluetooth: '+(bt?'available':'NOT available')+
    '<br>Live scanning: '+(scan?'available':'not available \u2014 using Chrome\u2019s picker')+
    '<br>Origin: '+location.origin+'<hr style="border:none;border-top:1px solid #e6eaee">';
  head.dataset.head='1';
  if(diagEl.firstChild&&diagEl.firstChild.dataset&&diagEl.firstChild.dataset.head)
    diagEl.replaceChild(head,diagEl.firstChild); else diagEl.insertBefore(head,diagEl.firstChild);
  return {secure,bt,scan};
}
function renderHubs(){
  const conns=connectedHubs(), atMax=conns.length>=MAX_HUBS;
  listEl.innerHTML='';
  refreshBtn.disabled=atMax||busy;
  if(conns.length>0){
    refreshBtn.innerHTML=ICON_ADD;
    refreshBtn.classList.add('add');
    refreshBtn.setAttribute('aria-label','Add another Smarthub');
    refreshBtn.title='Add another Smarthub';
  }else{
    refreshBtn.innerHTML=ICON_REFRESH;
    refreshBtn.classList.remove('add');
    refreshBtn.setAttribute('aria-label','Search again');
    refreshBtn.title='Search for Smarthubs';
  }
  if(atMax){
    setHint('Up to '+MAX_HUBS+' Smarthubs at a time. Disconnect one to choose another.',true);
  }else if(conns.length>0&&!busy&&(!hintEl.textContent||hintEl.dataset.auto)){
    setHint(conns.length+' of '+MAX_HUBS+' Smarthubs connected. Press + to add another.',true);
  }else if(conns.length===0&&hintEl.dataset.auto){
    setHint('',false);
  }
  if(hubs.size===0){const p=document.createElement('div');
    p.style.cssText='color:#a9b4bf;font-size:14px;padding:14px 6px';
    p.textContent='No Smarthubs yet. Switch the hub on, then press the search button below.';
    listEl.appendChild(p);return;}
  const disconnected=[...hubs.values()].filter(h=>!h.connected);
  const ordered=conns.concat(disconnected);
  ordered.forEach(h=>{
    const r=document.createElement('div');let cls='row ';
    const slot=h.connected?conns.indexOf(h)+1:0;
    if(h.connected) cls+=h.pressed?'pressed':'connected';
    else if(atMax) cls+='blocked'; else cls+=h.pressed?'pressed':'found';
    if(h.connected&&conns.length>1) cls+=' draggable';
    r.className=cls;
    if(slot) r.dataset.slot=String(slot);
    if(h.connected&&conns.length>1){
      const grip=document.createElement('span');grip.className='hdrag';
      grip.title='Drag to reorder';grip.setAttribute('aria-hidden','true');
      grip.innerHTML='<svg viewBox="0 0 16 20"><circle cx="5" cy="4" r="1.5"/><circle cx="11" cy="4" r="1.5"/><circle cx="5" cy="10" r="1.5"/><circle cx="11" cy="10" r="1.5"/><circle cx="5" cy="16" r="1.5"/><circle cx="11" cy="16" r="1.5"/></svg>';
      r.appendChild(grip);
      r.addEventListener('pointerdown',ev=>{
        if(ev.button!==undefined&&ev.button!==0) return;
        if(ev.target&&ev.target.closest&&ev.target.closest('button')) return;
        hubDrag={pointerId:ev.pointerId,fromIdx:slot-1,toIdx:slot-1,startY:ev.clientY,row:r,active:false};
      });
    }
    if(h.connected){
      const sb=document.createElement('span');sb.className='slotbadge';sb.dataset.slot=String(slot);
      sb.textContent='#'+slot;r.appendChild(sb);
    }
    const br=document.createElement('div');br.className='hbrick';r.appendChild(br);
    const nm=document.createElement('div');nm.className='nm';nm.textContent=h.name||'Unnamed hub';
    nm.title=h.name||'Unnamed hub';r.appendChild(nm);
    if(h.connected){
      if(conns.length>1){
        const sc=document.createElement('div');sc.className='slotctrl';
        const up=document.createElement('button');up.className='slotup';up.title='Move slot up';
        up.textContent='\u25b2';up.disabled=slot===1;
        up.onclick=e=>{e.stopPropagation();moveHubSlot(h,-1);};
        const dn=document.createElement('button');dn.className='slotdown';dn.title='Move slot down';
        dn.textContent='\u25bc';dn.disabled=slot===conns.length;
        dn.onclick=e=>{e.stopPropagation();moveHubSlot(h,1);};
        sc.appendChild(up);sc.appendChild(dn);r.appendChild(sc);
      }
      const b=document.createElement('div');b.className='batt';
      b.textContent=(h.battery!=null?h.battery+'%':'--');r.appendChild(b);
      if(h.voltageMv!=null||h.currentMa!=null){
        const vc=document.createElement('div');vc.className='voltcur';
        vc.textContent=(h.voltageMv!=null?(h.voltageMv/1000).toFixed(2)+'V':'--')+' / '+
                        (h.currentMa!=null?h.currentMa.toFixed(0)+'mA':'--');
        r.appendChild(vc);
      }
      if(h.nameChar){const ed=document.createElement('button');ed.className='rename';ed.title='Rename';
        ed.innerHTML='<svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16z"/></svg>';
        ed.onclick=e=>{e.stopPropagation();renameHub(h);};r.appendChild(ed);}
      if(h.offChar){const pw=document.createElement('button');pw.className='poweroff';pw.title='Power off hub';
        pw.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 3v9M7 6.5a7 7 0 1 0 10 0"/></svg>';
        pw.onclick=e=>{e.stopPropagation();powerOffHub(h);};r.appendChild(pw);}
      const k=document.createElement('button');k.className='kill';k.title='Disconnect';
      k.innerHTML='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      k.onclick=e=>{e.stopPropagation();disconnect(h);};r.appendChild(k);
    } else if(!atMax){ r.onclick=()=>connect(h.device); }
    if(!h.connected){const f=document.createElement('button');f.className='forget';f.title='Remove from list';
      f.innerHTML='<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
      f.onclick=e=>{e.stopPropagation();forgetHub(h);};r.appendChild(f);}
    listEl.appendChild(r);
  });
}
function setHubWidget(){
  const conns=connectedHubs(), w=document.getElementById('hub'), st=w.querySelector('.state');
  w.classList.toggle('on',conns.length>0);
  w.dataset.count=String(conns.length);
  if(conns.length===0){
    st.textContent='Not connected';
  }else if(conns.length===1){
    st.textContent=conns[0].name||'Unnamed hub';
  }else{
    st.innerHTML='';
    conns.forEach((h,idx)=>{
      const slot=idx+1;
      const line=document.createElement('div');line.className='hubline';
      const badge=document.createElement('span');badge.className='hslot';badge.dataset.slot=String(slot);
      badge.textContent=String(slot);
      const name=document.createElement('span');name.className='hname';
      name.textContent=h.name||'Unnamed hub';
      line.appendChild(badge);line.appendChild(name);st.appendChild(line);
    });
  }
  renderPortTiles();
  const multi=conns.length>1;
  if(multi!==lastMultiHub){ lastMultiHub=multi; render(); }
}
/* removes a hub that isn't connected from the list. If it is remembered, it is
   removed from the remembered list too, so auto-reconnect doesn't look for it on the next load. */
function forgetHub(h){
  const id=h.device.id;
  hubs.delete(id);
  hubOrder=hubOrder.filter(x=>x!==id);
  let remaining=null;
  try{
    const rawList=localStorage.getItem(LAST_HUBS_KEY);
    if(rawList){
      const arr=JSON.parse(rawList);
      if(Array.isArray(arr)){
        remaining=arr.filter(x=>x&&x.id!==id);
        if(remaining.length) localStorage.setItem(LAST_HUBS_KEY,JSON.stringify(remaining));
        else localStorage.removeItem(LAST_HUBS_KEY);
      }
    }
  }catch(e){}
  try{
    const raw=localStorage.getItem(LAST_HUB_KEY);
    if(raw&&JSON.parse(raw).id===id){
      if(remaining&&remaining.length) localStorage.setItem(LAST_HUB_KEY,JSON.stringify(remaining[0]));
      else localStorage.removeItem(LAST_HUB_KEY);
    }
  }catch(e){}
  log('removed '+(h.name||id)+' from the list');
  renderHubs();setHubWidget();
}
/* ---- renaming the hub (writes the same Name ID characteristic connect() reads).
   20 bytes is a conservative hard cap: the factory default "LPF2 Smart Hub 2 I/O"
   is 20, and 20 is the most one default-MTU BLE write carries. */
const HUB_NAME_MAX_BYTES=20;
function validateHubName(name){
  const n=String(name).trim();
  if(!n) throw new Error('Name cannot be empty.');
  if(new TextEncoder().encode(n).length>HUB_NAME_MAX_BYTES)
    throw new Error('Name is too long (max '+HUB_NAME_MAX_BYTES+' bytes).');
  return n;
}
/* writes, then reads back what the hub reports — some clones accept the write
   without storing it, so the read-back is the source of truth */
async function writeHubName(char,name){
  await char.writeValue(new TextEncoder().encode(name));
  const got=new TextDecoder().decode(await char.readValue()).replace(/\0+$/,'');
  if(got!==name) throw new Error('The hub did not accept the new name (it still reports "'+got+'").');
  return got;
}
async function renameHub(h){
  const input=window.prompt('New name for this Smarthub (max '+HUB_NAME_MAX_BYTES+' bytes):',h.name||'');
  if(input===null) return;
  try{
    const name=await writeHubName(h.nameChar,validateHubName(input));
    h.name=name;syncRememberedHubs();
    log(hubLogPrefix(h)+'renamed to '+name);flashBanner('Hub renamed to "'+name+'"');
  }catch(e){log(hubLogPrefix(h)+'rename failed: '+e.message);flashBanner('Could not rename: '+e.message);}
  renderHubs();setHubWidget();renderPorts();
}
/* ---- remote power off. The hub drops the link as it shuts down, so a failed write on
   a link that is already gone counts as success. */
async function writePowerOff(char){ await char.writeValue(new Uint8Array([0])); }
async function powerOffHub(h){
  if(!window.confirm('Power off this Smarthub? It must be switched on again by hand.')) return false;
  haltEverything('hub powering off',h);
  try{ await writePowerOff(h.offChar); }
  catch(e){
    if(h.device.gatt.connected){log(hubLogPrefix(h)+'power off failed: '+e.message);flashBanner('Could not power off: '+e.message);return false;}
  }
  log(hubLogPrefix(h)+'power off sent');flashBanner('Smarthub powered off');
  return true;
}
async function connect(device){
  if(!device) return;
  const prev=hubs.get(device.id);
  if(prev&&prev.connected) return;
  if(connectedHubs().length>=MAX_HUBS){
    setHint('Up to '+MAX_HUBS+' Smarthubs at a time. Disconnect one to choose another.',true);
    return;
  }
  if(busy) return; busy=true;renderHubs();
  try{
    log('connecting to '+(device.name||device.id)+' ...');
    /* Chrome's gatt.connect() can hang forever after a failed attempt; without a
       deadline `busy` would never clear and the UI would be stuck. */
    let timer;
    const server=await Promise.race([device.gatt.connect(),
      new Promise((_,rej)=>{timer=setTimeout(()=>rej(new Error('Connection timed out. Switch the hub off and on, then try again.')),connectTimeoutMs);})
    ]).finally(()=>clearTimeout(timer));
    const svc=await server.getPrimaryService(HUB_SERVICE);
    let name=device.name,nameChar=null;
    try{const c=await svc.getCharacteristic(C_NAME);nameChar=c;
      name=new TextDecoder().decode(await c.readValue()).replace(/\0+$/,'');}catch(e){log('name read failed: '+e.message);}
    const h=hubs.get(device.id)||{device};
    h.device=device;h.name=name;h.nameChar=nameChar;h.connected=true;h.pressed=false;
    h.io=createHubIO();
    hubs.set(device.id,h);
    if(hubOrder.indexOf(device.id)<0) hubOrder.push(device.id);
    await Telemetry.wireButtonBattery(h,svc,server);
    try{
      const io=await server.getPrimaryService(IO_SERVICE);
      h.out=await io.getCharacteristic(C_OUTPUT);
      h.inp=await io.getCharacteristic(C_INPUT);
      h.val=await io.getCharacteristic(C_SENSOR);
      await h.val.startNotifications();
      if(!h._onSensor) h._onSensor=ev=>onSensorValue(ev,h);
      if(h.val.removeEventListener) h.val.removeEventListener('characteristicvaluechanged',h._onSensor);
      h.val.addEventListener('characteristicvaluechanged',h._onSensor);
      log(hubLogPrefix(h)+'I/O characteristics ready');
      await Telemetry.wireVoltageCurrent(h,io);
    }catch(e){log(hubLogPrefix(h)+'I/O service unavailable: '+e.message);}
    try{h.offChar=await svc.getCharacteristic(C_OFF);}catch(e){h.offChar=null;log(hubLogPrefix(h)+'power-off unavailable: '+e.message);}
    try{const ac=await svc.getCharacteristic(C_ATTACHED);await ac.startNotifications();
      if(!h._onPort) h._onPort=ev=>onPortEvent(ev,h);
      if(ac.removeEventListener) ac.removeEventListener('characteristicvaluechanged',h._onPort);
      ac.addEventListener('characteristicvaluechanged',h._onPort);
    }catch(e){log(hubLogPrefix(h)+'attached-IO unavailable: '+e.message);}
    if(!h.wired){h.wired=true;
      device.addEventListener('gattserverdisconnected',()=>{
        haltEverything('hub disconnected',h);
        h.connected=false;h.pressed=false;h.battery=null;h.voltageMv=null;h.currentMa=null;
        h.out=null;h.inp=null;h.val=null;h.nameChar=null;h.offChar=null;
        hubOrder=hubOrder.filter(id=>id!==device.id);
        clearSensors(h);
        log(hubLogPrefix(h)+'disconnected');setHint('',false);renderHubs();setHubWidget();});}
    syncRememberedHubs();
    log(hubLogPrefix(h)+'connected');setHint('',false);
  }catch(e){log('connect failed: '+e.message);setHint('Could not connect: '+e.message,false);
    const h=hubs.get(device.id);if(h)h.connected=false;
    hubOrder=hubOrder.filter(id=>id!==device.id);
    /* cancel any pending/half-open link so the next attempt starts clean */
    try{device.gatt.disconnect();}catch(_){}
  }finally{busy=false;renderHubs();setHubWidget();renderPorts();}
}
async function disconnect(h){
  haltEverything('hub disconnected',h);
  /* put the LED back before the link goes down, so the next person to pick this
     hub up doesn't find it still showing the last program's colour */
  try{ if(h.out) await ledSet(LED_IDLE,h); }
  catch(e){ log(hubLogPrefix(h)+'could not reset the light: '+e.message); }
  try{if(h.device.gatt.connected)h.device.gatt.disconnect();log(hubLogPrefix(h)+'disconnect requested');}
  catch(e){log(hubLogPrefix(h)+'disconnect error: '+e.message);}
  h.connected=false;h.pressed=false;h.battery=null;h.voltageMv=null;h.currentMa=null;
  h.out=null;h.inp=null;h.val=null;h.offChar=null;
  if(h.device&&h.device.id) hubOrder=hubOrder.filter(id=>id!==h.device.id);
  clearSensors(h);
  setHint('',false);renderHubs();setHubWidget();render();
}
async function search(){
  if(connectedHubs().length>=MAX_HUBS){
    setHint('Up to '+MAX_HUBS+' Smarthubs at a time. Disconnect one to choose another.',true);
    return;
  }
  const cap=capabilities();
  if(!cap.secure){setHint('Serve this page over https:// or http://localhost.',false);return;}
  if(!cap.bt){setHint('Web Bluetooth is not available in this browser.',false);return;}
  if(cap.scan) return liveScan();
  setHint('Chrome will show its own list of nearby Smarthubs.',false);
  try{const device=await navigator.bluetooth.requestDevice({
      filters:[{services:[HUB_SERVICE]}],
      optionalServices:[IO_SERVICE,'battery_service','device_information']});
    if(!hubs.has(device.id))hubs.set(device.id,{device,name:device.name,connected:false,pressed:false});
    renderHubs();connect(device);
  }catch(e){log('picker cancelled/failed: '+e.message);setHint('',false);}
}
async function liveScan(){
  if(scanning){scanning.stop();scanning=null;}
  setHint('Scanning for Smarthubs\u2026',false);
  try{navigator.bluetooth.addEventListener('advertisementreceived',onAdvert);
    scanning=await navigator.bluetooth.requestLEScan({filters:[{services:[HUB_SERVICE]}],keepRepeatedDevices:true});
    log('live scan started');
    setTimeout(()=>{if(scanning){scanning.stop();scanning=null;log('scan stopped');
      setHint('Scan finished. Press search to look again.',false);}},20000);
  }catch(e){log('requestLEScan failed: '+e.message);setHint('Live scanning refused; using Chrome\u2019s picker.',false);}
}
function onAdvert(e){
  const h=hubs.get(e.device.id)||{device:e.device,connected:false,pressed:false};
  h.device=e.device;h.name=e.name||h.name||e.device.name;h.rssi=e.rssi;
  let dump='';
  e.manufacturerData&&e.manufacturerData.forEach((v,k)=>{dump+=' mfr'+k+'=['+[...new Uint8Array(v.buffer)].join(',')+']';});
  e.serviceData&&e.serviceData.forEach((v,k)=>{dump+=' svc'+String(k).slice(4,8)+'=['+[...new Uint8Array(v.buffer)].join(',')+']';});
  if(dump) log((h.name||e.device.id)+dump);
  hubs.set(e.device.id,h);renderHubs();
}
function openPanel(){
  panel.classList.add('open'); scrim.classList.add('open'); work.classList.add('dim');
  panel.setAttribute('aria-hidden','false'); capabilities(); renderHubs();
}
function closePanel(){
  panel.classList.remove('open'); scrim.classList.remove('open'); work.classList.remove('dim');
  panel.setAttribute('aria-hidden','true');
}
document.getElementById('hub').onclick=openPanel;
document.getElementById('close').onclick=closePanel;
document.getElementById('scrim').onclick=closePanel;   /* tapping the canvas closes it */
refreshBtn.onclick=search;
document.getElementById('diagtoggle').onclick=()=>document.getElementById('diagwrap').classList.toggle('closed');
document.getElementById('copylog').onclick=copyLog;
restoreProgram();
restoreCustomSound();
drawTray();render();
capabilities();renderHubs();
autoReconnect();
