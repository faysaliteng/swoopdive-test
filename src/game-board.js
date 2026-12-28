'use strict';
// Visible board measurements for a model planning multi-step moves.
// Centers and colors are unsmoothed so that small changes survive.
function createBoard(shape,width,height){
  if(shape===undefined)return null;
  if(!Array.isArray(shape)||shape.length!==2||!shape.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=20)||
      shape[0]*4>width||shape[1]*4>height)throw Error('Choose a 1–20 column and row grid with at least four samples per cell');
  const [cols,rows]=shape;
  const samples=Array.from({length:rows*cols},(_,i)=>{
    const col=i%cols,row=Math.floor(i/cols);
    const x=(col+.5)*width/cols,y=(row+.5)*height/rows,indices=[];
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const px=Math.floor(x+dx*width/cols*.17),py=Math.floor(y+dy*height/rows*.17);
      indices.push(4*(py*width+px));
    }
    return {col,row,x,y,indices};
  });
  let previous=null,stableSince=null;
  return (frame,xx,yy)=>{
    const {data,at}=frame;
    if(data.length!==width*height*4||frame.width!==width||frame.height!==height)throw Error('Board geometry changed');
    const next=new Uint8Array(samples.length*75);
    let index=0;
    const changes=[];
    const cells=samples.map((p,i)=>{
      const sum=[0,0,0],square=[0,0,0];
      let delta=0;
      for(const k of p.indices)for(let c=0;c<3;c++){
        const n=data[k+c];sum[c]+=n;square[c]+=n*n;
        if(previous)delta+=Math.abs(previous[index]-n);
        next[index++]=n;
      }
      const contrast=Math.sqrt(Math.max(0,square.reduce((v,s,c)=>v+s/25-(sum[c]/25)**2,0)/3));
      const change=previous?Math.round(delta/75):0;
      if(change>=9)changes.push(i);
      return {col:p.col,row:p.row,x:xx(p.x),y:yy(p.y),rgb:sum.map(n=>Math.round(n/25)),contrast:Math.round(contrast),change};
    });
    if(!previous||changes.length)stableSince=at;
    previous=next;
    return {cols,rows,cells,changes,stableMs:Math.max(0,at-stableSince)};
  };
}
module.exports={createBoard};
