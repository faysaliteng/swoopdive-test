'use strict';
// Admissible input vocabularies calibrated from example screenshots at
// 300x160. Each row describes choices, never an action order or an answer.
// The learned value function decides which choice to make on each frame.
const range=(a,n,step)=>Array.from({length:n},(_,i)=>Math.round(a+step*i));
const grid=(xs,ys)=>ys.flatMap(y=>xs.map(x=>[x,y]));
const keys=(list,ms=150,rest=25)=>list.split(' ').map(k=>({kind:'keys',keys:k==='-'?[]:k.split('+'),ms,rest}));
const points=(pairs,kind='click',ms=25,rest=175)=>pairs.map(([x,y])=>({kind,x,y,ms,rest}));
const swipes=(pairs,deltas,ms=100,rest=250)=>pairs.flatMap(([x,y])=>deltas.map(([dx,dy])=>({kind:'drag',x,y,x2:x+dx,y2:y+dy,ms,rest}))).filter(a=>a.x2>0&&a.y2>0&&a.x2<300&&a.y2<160);
const directions='left right up down',turn='up up+left up+right left right down';
function choices(id){
  const tile=grid(range(36,7,38),range(20,5,30));
  switch(id){
    case 1:return points(grid([60,120,180,240],[51,99,146]));
    case 2:case 60:return swipes(grid([30,90,150,210,270],[45,80,115]),[[0,-40]],50,100);
    case 3:return keys('d f j k -',60,25);
    case 4:return keys(directions+' -',100,75);
    case 5:case 6:case 10:case 41:return [50,150,250,400,600,900].flatMap(r=>keys('space -',50,r));
    case 7:case 9:return points(tile,'move',200,0);
    case 8:case 12:return points(grid(range(20,11,26),[135,145]),id===8?'move':'click',100,25);
    case 13:return points(grid([280],range(10,15,10)),'move',50,0);
    case 11:case 18:case 27:case 30:case 36:case 38:case 39:case 48:return keys(directions,125,75);
    case 14:case 17:return keys('left right -',125);
    case 15:case 19:case 54:return keys(turn+' - down+left down+right',250);
    case 16:return keys('right left right+space left+space space',300);
    case 20:case 25:case 26:return keys(directions+' space right+space left+space up+space',175);
    case 21:return points([[126,56],[173,57],[127,101],[172,103]],'click',50,650);
    case 22:return points([[75,80],[140,42],[140,117]],'click',50,450);
    case 23:return swipes(grid([65,110,190,245],[20,70,140]),[[38,16],[-35,-16]]);
    case 24:return points([[150,150],[68,54],[110,54],[156,54],[197,54],[270,54],[25,105],[87,105],[125,105],[174,105],[214,105]],'click',50,500);
    case 28:return keys(directions+' space',75);
    case 29:return points(grid(range(83,8,19),range(14,8,19)));
    case 31:return points(grid(range(105,7,14),range(33,7,14)),'click',50,750);
    case 32:return points(grid(range(79,7,23.5),[75]),'click',50,700);
    case 33:return points(grid(range(54,6,37),[22,58,80,106]));
    case 34:return points(grid(range(43,12,19),range(21,7,19)));
    case 35:return swipes(grid([97,118,163,210],[42,69,91,116]),[[55,0],[-55,0],[0,40],[0,-40]]);
    case 37:return points(tile.concat([[150,150]]));
    case 40:return points(grid([59,84,111,138,166,210,232,256,278],[33,58,80,105,128]));
    case 42:case 43:case 44:case 45:return swipes([[30,55],[80,80],[35,62],[37,120],[31,135]],grid([32,73,125,210],[-45,-20,0,20,45]),150,1500);
    case 46:case 47:return points(grid(range(25,11,25),[25,48,71]),'click',25,375);
    case 49:return keys('a b c d e f g h i j k l m n o p q r s t u v w x y z',60);
    case 50:return swipes(tile,[[38,0],[-38,0],[0,30],[0,-30]]);
    case 51:return keys('up up+left up+right down -',350,0);
    case 52:return keys('up down left right up+left up+right down+left down+right -',150,0);
    case 53:return keys('left right up down -',125,200);
    case 55:return keys(directions+' space space+up space+down space+left space+right -',225,0);
    case 56:case 57:return keys(turn+' w s up+w up+s space -',450,0);
    case 58:return keys(directions+' left+up right+up left+down right+down space -',375,25);
    case 59:return [[],['left'],['right']].flatMap(k=>points(grid(range(102,17,6),[74,80,86]),'click',850,2925).map(a=>({...a,keys:k})));
    case 61:return points(grid(range(25,11,25),[27,55,80,105]),'click',50,450);
    case 62:return points(grid(range(105,10,10),[79,92,106,124]),'move',100,0);
    case 63:return keys(turn+' down+left down+right',375,0);
    case 64:return keys(directions+' a s d space',75,75);
    case 65:return points(grid([109,131,154,177],[56,70,85,96]),'click',50,1000);
    default:throw Error('Unknown task');
  }
}
module.exports={choices};
