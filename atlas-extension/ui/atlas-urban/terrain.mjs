import {hydrology} from './hydrology.mjs';
// All units here are local schematic units. No SQL or world coordinates.
export function random(key) {
  let n=2166136261;
  for(const c of key) n=Math.imul(n^c.codePointAt(0),16777619);
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}
export const dist=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
export const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
export function terrain(input){
  return hydrology(input,k=>random(input.seed+'|'+k));
}

// Split land recursively, preserving the two ends of every new street.
// Different branches can form T junctions. No fixed axes or city templates.
export function subdivide(t){
  const cells=[], lines=[];
  const road=(a,b,c,d,width)=>lines.push({a,b,c,d,width});
  function divide(box,key,depth){
    const {a,b,c,d,side}=box;
    const x=c-a,y=d-b;
    const min=82;
    if(Math.max(x,y)<min*2 || (Math.max(x,y)<min*2.45 && t.rand(key+'stop')<.52)){
      cells.push({...box,id:key});
      return;
    }
    const cut=(length,start)=>start+min+Math.round((length-min*2)*(.2+t.rand(key+'cut')*.6));
    const width=depth<2?15:depth<4?10:7;
    if(y<min*2||x>=min*2&&x/y>.85+.3*t.rand(key+'axis')){
      const m=cut(x,a);
      road(m,b,m,d,width);
      divide({a,b,c:m,d,side},key+'0',depth+1);
      divide({a:m,b,c,d,side},key+'1',depth+1);
    }else{
      const m=cut(y,b);
      road(a,m,c,m,width);
      divide({a,b,c,d:m,side},key+'0',depth+1);
      divide({a,b:m,c,d,side},key+'1',depth+1);
    }
  }
  for(const box of t.sides){
    const {a,b,c,d}=box;
    road(a,b,c,b,10);road(c,b,c,d,10);road(a,d,c,d,10);road(a,b,a,d,10);
    divide(box,box.side,0);
  }
  return {cells,lines};
}
