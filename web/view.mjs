import {distance} from '#engine';
import rules from '#rules' with {type:'json'};

const {width:W,height:H} = rules.map;
const tau = Math.PI*2;
const palette = {A:'#55c6ff',B:'#ff7469',N:'#abbacc'};
const gold = '#ffcf67';
function disc(c,x,y,r,fill) {
  c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=fill;c.fill();
}
function ring(c,x,y,r,color,line=1.6,start=0,arc=tau) {
  c.beginPath();c.arc(x,y,r,start,start+arc);
  c.strokeStyle=color;c.lineWidth=line;c.stroke();
}
function glow(c,x,y,r,color) {
  const gradient=c.createRadialGradient(x,y,0,x,y,r);
  gradient.addColorStop(0,color);gradient.addColorStop(1,color.slice(0,7)+'00');
  disc(c,x,y,r,gradient);
}
function randomizer(seed) {
  let s=seed;
  return ()=>((s=Math.imul(1664525,s)+1013904223>>>0)/2**32);
}

// Pre-render a low-frequency nebula and two layers of stars, independent of the map seed.
function sky() {
  const layer=document.createElement('canvas');
  layer.width=W;layer.height=H;
  const c=layer.getContext('2d');
  const random=randomizer(71000);
  c.fillStyle='#050a15';c.fillRect(0,0,W,H);
  c.globalCompositeOperation='lighter';
  for(let i=0;i<1450;i++){
    const x=random()*W, y=H*.8-x*.39+(random()+random()-1)*400+Math.sin(x*.008)*87;
    const tint=random()>.58?'#583284':'#164882';
    glow(c,x,y,15+random()*135,tint+'08');
  }
  for(let i=0;i<4400;i++){
    const x=random()*W,y=random()*H,r=random()**5*1.4+.22;
    c.globalAlpha=random()*.64+.18;
    disc(c,x,y,r,random()>.78?'#a0dcff':'#d9ddff');
    if (r>1.56) {
      glow(c,x,y,9,'#69baff70');
      c.fillStyle='#98cfff80';c.fillRect(x-4,y-.4,8,.8);c.fillRect(x-.4,y-4,.8,8);
    }
  }
  return layer;
}

function sphere(p,c,r,ink) {
  const random=randomizer(p.id+37);
  c.save();
  c.beginPath();c.arc(0,0,r,0,tau);c.clip();
  const base=c.createRadialGradient(-.43*r,-.55*r,0,-.2*r,-.25*r,1.46*r);
  base.addColorStop(0,'#effaff');base.addColorStop(.26,ink);base.addColorStop(.83,'#081022');
  c.fillStyle=base;c.fillRect(-r,-r,r*2,r*2);
  c.rotate(p.id*1.58-.33);
  for(let k=0;k<17;k++){
    const y=(random()*2-1)*r;
    c.strokeStyle=k%3?'#08112532':'#f0fbff31';
    c.lineWidth=.7+random()*2;
    c.beginPath();c.moveTo(-r,y);c.quadraticCurveTo(0,y+r*.45,r,y+1);c.stroke();
  }
  c.restore();
  ring(c,0,0,r,ink,1.5);
}

function drawPlanet(c,p,focus,tick,fontSize) {
  c.save();c.translate(p.x,p.y);
  const objective=p.kind==='objective',home=!!p.homeOf;
  const r=home?31:objective?23:13+p.baseProduction*1.18;
  const color=palette[p.owner??'N'];
  const ink=objective&&!p.owner?gold:color;
  const outline=r+(home?8:objective?9:4);
  glow(c,0,0,r*2.55,ink+(p.owner||objective?'68':'26'));
  if (p.owner)ring(c,0,0,r+4,color+'9a',1.7);
  if (home) {
    ring(c,0,0,r+8,color,2.5);
    c.strokeStyle=color;c.lineWidth=2;
    c.beginPath();c.ellipse(0,0,r*1.58,r*.38,-.38,0,tau);c.stroke();
  }
  if (objective) {
    ring(c,0,0,r+9,gold,2.4);
    for(let k=0;k<4;k++){
      c.rotate(Math.PI/2);disc(c,0,-r-9,3.5,gold);
    }
  }
  sphere(p,c,r,ink);
  if(p.loss){
    for(let j=0;j<6;j++)ring(c,0,0,outline+4,j%2?'#ff704c':'#ffe1ac',4,tick*2+j*tau/6,.64);
    glow(c,0,-r,r*.9,'#ffb54faf');
  }
  if (focus) {
    for(let k=0;k<4;k++)ring(c,0,0,outline+9,'#f3fbff',2.8,k*Math.PI/2+.48,.61);
  }
  const count = Object.values(p.forces).reduce((v,n)=>v+n,0);
  c.font='bold '+fontSize+'px Consolas, monospace';
  const width=c.measureText(String(count)).width+11;
  const y=outline+fontSize*.62+1;
  c.fillStyle='#050c18d9';c.beginPath();c.roundRect(-width/2,y-fontSize*.52,width,fontSize*1.08,5);c.fill();
  c.textAlign='center';c.textBaseline='middle';c.fillStyle=p.owner?color:objective?gold:'#d5e0ea';
  c.fillText(count,0,y+1);
  c.restore();
}

function fleet(c,f,planets,fraction,selected) {
  const a=planets[f.from],b=planets[f.to],len=distance(a,b);
  const step=rules.travel.speed;
  const along=f.elapsed*step+fraction*Math.min(step,len-f.elapsed*step);
  const color=palette[f.side];
  const focus=selected===b.id || selected===a.id;
  c.save();c.translate(a.x,a.y);c.rotate(Math.atan2(b.y-a.y,b.x-a.x));
  c.lineWidth=focus?2.2:1.4;c.strokeStyle=color+(focus?'bd':'65');
  c.setLineDash([6,8]);c.beginPath();c.moveTo(0,0);c.lineTo(len,0);c.stroke();c.setLineDash([]);
  c.translate(along,0);
  const n=f.ships>65?9:f.ships>35?5:f.ships>12?3:1;
  for(let i=0;i<n;i++){
    const tier=Math.ceil(i/2),x=-tier*13,y=(i%2?1:-1)*tier*6;
    const trail=c.createLinearGradient(x-35,0,x,0);
    trail.addColorStop(0,color+'00');trail.addColorStop(1,color+'bd');
    c.fillStyle=trail;c.fillRect(x-35,y-1.7,35,3.4);
    c.fillStyle=color;c.beginPath();c.moveTo(x+8,y);c.lineTo(x-7,y-5);c.lineTo(x-4,y);c.lineTo(x-7,y+5);c.fill();
    disc(c,x,y,1.9,'#f3fbff');
  }
  c.restore();
}

export function createView(canvas,onSelect) {
  const c=canvas.getContext('2d'),background=sky();
  let current;
  function nearest(e) {
    const rect=canvas.getBoundingClientRect();
    const point={x:(e.clientX-rect.left)*W/rect.width,y:(e.clientY-rect.top)*H/rect.height};
    return current?.planets.find(p=>distance(p,point)<46);
  }
  canvas.onclick=e=>{const p=nearest(e);if(p)onSelect(p.id)};
  canvas.onpointermove=e=>{canvas.style.cursor=nearest(e)?'pointer':'crosshair'};
  return function paint(state,next,progress,selected) {
    current=state;
    const w=canvas.clientWidth;
    const px=Math.round(w*Math.min(2.5,Math.max(devicePixelRatio,W/w)));
    if(canvas.width!==px){
      canvas.width=px;canvas.height=Math.round(px*H/W);
    }
    c.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
    c.drawImage(background,0,0);
    for (const f of state.flights) fleet(c,f,state.planets,progress,selected);
    if(next && progress)for(const e of next.events)if(e.type==='launch') fleet(c,e,state.planets,progress,selected);
    for (const p of state.planets) drawPlanet(c,p,p.id===selected,state.turn+progress,
      Math.min(31,Math.max(20,Math.round(12.5*W/w))));
  };
}
