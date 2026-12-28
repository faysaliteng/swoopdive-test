'use strict';
// A visual cue for objects that pop into view and then stop moving.
// Unlike a persistent track, a single visual onset implies no identity or velocity.
(function(root){
  function createMotionFocus(){
    let last=null,at=-Infinity,w,h,cols,rows,count,sx,sy,highlight;
    function reset(){
      if(last)last.fill(0);
      last=highlight=null;at=-Infinity;
    }
    function update(frame){
      const {data,width,height}=frame,now=frame.at;
      if(!Number.isFinite(now)||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
         width*height>518400||!data||data.length!==width*height*4||data.BYTES_PER_ELEMENT!==1)throw Error('Expected preview RGBA frame');
      if(now<=at)return null;
      if(width!==w||height!==h||!last||now-at>300){
        reset();
        w=width;h=height;cols=Math.ceil(w/8)+2;rows=Math.ceil(h/8)+2;
        last=new Uint8Array(data);
        count=new Uint16Array(cols*rows);sx=new Uint32Array(count.length);sy=new Uint32Array(count.length);
        at=now;return null;
      }
      at=now;count.fill(0);sx.fill(0);sy.fill(0);
      let n=0;
      for(let y=0;y<h;y+=2){
        const row=((y>>3)+1)*cols+1;
        for(let x=0,i=4*y*w;x<w;x+=2,i+=8){
          if(!data[i+3]||!last[i+3])continue;
          const d=Math.abs(data[i]-last[i])+Math.abs(data[i+1]-last[i+1])+Math.abs(data[i+2]-last[i+2]);
          if(d<100)continue;
          const k=row+(x>>3);
          count[k]++;sx[k]+=x;sy[k]+=y;n++;
        }
      }
      last.set(data);
      if(n>w*h*.035){highlight=null;return null;} // large scroll or cut
      let best=0,x=0,y=0;
      if(n>=5)for(let j=1;j<rows-1;j++)for(let k=j*cols+1;k<(j+1)*cols-1;k++){
        if(count[k]<2)continue;
        let score=count[k],tx=sx[k],ty=sy[k];
        for(let a=k-cols;a<=k+cols;a+=cols){
          score+=count[a-1]+count[a]+count[a+1];
          tx+=sx[a-1]+sx[a]+sx[a+1];ty+=sy[a-1]+sy[a]+sy[a+1];
        }
        if(score>best){best=score;x=tx/score;y=ty/score;}
      }
      if(best>=7&&best>=n*.16)highlight={x,y,at:now};
      if(!highlight||now-highlight.at>125)return null;
      return {...highlight,fresh:now===highlight.at};
    }
    return {update,reset};
  }
  const api={createMotionFocus};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.GlintFocus=Object.freeze(api);
})(globalThis);
