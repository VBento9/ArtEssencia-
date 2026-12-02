'use strict';
// Offline DGT administrative lookup for public settlement reference points only.
// No network dependency, client coordinates, checkout eligibility or address matching.
const {gunzipSync}=require('node:zlib');
const data=JSON.parse(gunzipSync(Buffer.from(require('../data/mainland-municipal-boundaries.cjs'),'base64')));
const areas=data.map(({polygons,...admin})=>{
 const box=[Infinity,Infinity,-Infinity,-Infinity];
 return {...admin,box,polygons:polygons.map(p=>p.map(d=>{let x=0,y=0;const r=[];for(let i=0;i<d.length;i+=2){x+=d[i];y+=d[i+1];box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);r.push([x,y])}return r}))};
});
function ring(point,r){let inside=false;const [x,y]=point;for(let i=0,j=r.length-1;i<r.length;j=i++){
 const [ax,ay]=r[j],[bx,by]=r[i],dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
 if(len&&Math.abs((x-ax)*dy-(y-ay)*dx)<=len&&x>=Math.min(ax,bx)-1&&x<=Math.max(ax,bx)+1&&y>=Math.min(ay,by)-1&&y<=Math.max(ay,by)+1)return 2;
 if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
 }return inside?1:0;
}
function administration(coordinates){
 if(!Array.isArray(coordinates)||coordinates.length!==2||!coordinates.every(Number.isFinite))return null;
 const p=coordinates.map(v=>v*100000),matches=[];
 for(const a of areas){if(p[0]<a.box[0]-1||p[0]>a.box[2]+1||p[1]<a.box[1]-1||p[1]>a.box[3]+1)continue;
 for(const poly of a.polygons){let inside=false;for(const r of poly){const n=ring(p,r);if(n===2)return null;if(n===1)inside=!inside;}if(inside){matches.push(a);break}}
 }
 return matches.length===1?{municipality:matches[0].municipality,district:matches[0].district,municipalityCode:matches[0].id}:null;
}
module.exports={administration};
