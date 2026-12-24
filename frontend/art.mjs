// Original linework, generated deterministically. Run node art.mjs to redraw.
import {writeFileSync} from "node:fs";
const ink='#37362f',rust='#d85c32',paper='#faf9f5';
let seed=79;function random(){seed=seed*16807%2147483647;return seed/2147483647}
const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const circle=(x,y,r,c=ink)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="none"/>`;
const star=(x,y,r,c)=>`<path fill="${c}" stroke="none" transform="translate(${x} ${y}) scale(${r/10})" d="M0-12 Q.7-1 9 0 Q1 1 0 12 Q-1 1-9 0 Q-1-1 0-12"/>`;
function svg(name,w,h,items){
writeFileSync('public/'+name+'.svg',`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="none" stroke="${ink}" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round">${items}</svg>`)}
const ring=(front)=>repeat(21,i=>{
  const a=78+i*1.8,b=a*.181;
  return `<path stroke="${i<5||i>11&&i<15?ink:i===10?rust:'#716759'}" opacity="${i===6||i===17?0:0.6+random()*.4}" stroke-width="${i===20||i===3?1.5:.3+random()*.85}" d="M-${a} 0A${a} ${b} 0 0 ${front?0:1} ${a} 0"/>`
});
const planet=`<defs><clipPath id="disk"><circle r="54"/></clipPath><pattern id="shade" width="3.5" height="3.5" patternUnits="userSpaceOnUse"><path d="M0 0L0 4" stroke-width="1.6"/></pattern></defs>
<g transform="translate(192 88) rotate(-21)">
${ring(false)}
<circle r="54" fill="#ffedcf"/>
<g clip-path="url(#disk)">
<path d="M-58 6 Q0 25 58 6 L58 60H-58Z" fill="#e8965d"/>
<path d="M-58 -24 Q0 -9 58 -24 L58 -14 Q0 1-58 -14Z" fill="#efb480"/>
${repeat(87,i=>{const y=i*1.37-68;return `<path d="M-56 ${y}q56 21 112 0" stroke-width="${.25+random()*.92}" opacity="${y>20?.75:random()*.52}"/>`})}
<path d="M3 -54C68 -17 28 48-38 35L-30 68H61V-64Z" fill="url(#shade)"/>
${repeat(145,i=>circle((random()-.5)*108,(random()-.5)*108,random()*.66))}
</g>
<circle r="54" stroke-width="1.35"/>
<path fill="${paper}" stroke="none" d="M-114 0A114 21 0 0 0 114 0H78A78 14 0 0 1 -78 0Z"/>
${ring(true)}</g>`;
svg('orbit',360,177,`<path d="M23 136C54 33 290 -19 325 57S164 191 68 152" stroke-dasharray="2 5" stroke-width=".9" opacity=".58"/>
<path d="M54 156Q217 122 320 7" stroke-width=".6" stroke-dasharray="3 4"/>
${circle(66,78,7.5,rust)}${circle(299,121,4.5,ink)}${circle(252,32,2.1)}${circle(30,117,2.2)}
${star(107,45,10,ink)}${star(281,144,10,rust)}${star(322,82,6,ink)}${star(24,98,4,ink)}${star(91,156,5,ink)}
${repeat(46,()=>circle(Math.floor(30+random()*302),Math.floor(15+random()*147),random()*.95,'#777365'))}
${planet}
<g transform="translate(184 18)" stroke-width=".8"><path d="M-3 0H3M0-3V3"/></g>`);
svg('idea',76,58,`<circle cx="33" cy="30" r="13" fill="#ef995d" stroke-width="1.4"/>${repeat(24,i=>`<path transform="rotate(${i*15} 33 30)" d="M33 14L33 ${i%3===0?3:7+random()*4}"/>`)}<ellipse cx="33" cy="30" rx="34" ry="6" transform="rotate(-23 33 30)" stroke-width="1"/>${star(60,11,5,rust)}${circle(7,41,2)}`);
svg('topic',76,58,`<path d="M9 43L29 8 51 43Z" fill="#f1f5f1"/><path d="M29 8L45 5 67 39 51 43Z" fill="#98b8b1"/>${repeat(9,i=>`<path d="M${29+i*1.9} ${9-i*.32}l21 33" stroke-width=".5"/>`)}<path d="M3 25L24 26L39 22L71 12M39 22L71 19" stroke-width="1.6"/><path d="M24 26L39 22L71 15" stroke="${rust}" stroke-width="2"/><path d="M16 49H52" stroke-dasharray="2 3"/>${star(17,12,4,ink)}`);
svg('rewrite',76,58,`<path d="M9 48Q20 42 33 47T63 48" stroke="#a77a44" stroke-width="1.6"/>
<path d="M20 37Q23 26 33 19L47 30Q40 41 18 43Z" fill="#ffdea0"/><path d="M18 43L31 32"/>${circle(31,32,2)}
<path d="M31 20L46 34 50 30 35 16Z" fill="#f8f2e4"/><path d="M35 16L52 3Q59 2 63 13L50 30Z" fill="#c2965e"/>
${repeat(7,i=>`<path stroke-width=".7" d="M${36+2*i} ${16+2*i}l15 -14"/>`)}
${star(16,17,6,rust)}${star(61,34,4,ink)}`);
svg('brand',44,44,`<circle cx="22" cy="22" r="14" fill="${rust}" stroke="none"/><ellipse cx="22" cy="22" rx="22" ry="6.7" transform="rotate(-34 22 22)" stroke-width="2"/>${star(34,6,5,ink)}`)
