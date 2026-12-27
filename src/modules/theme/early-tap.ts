/**
 * Em celular lento a tela aparece uns 3 s antes de o React assumir, e um toque nesse meio
 * tempo sumia. Este script guarda o último toque em botão e o repete quando o botão acorda.
 * Links não passam por aqui: o navegador já os abre sozinho.
 */
export const EARLY_TAP_SCRIPT = `(function(){
var queued=null,since=0,timer=0;
function has(node,prefix){for(var key in node)if(key.indexOf(prefix)===0)return true;return false}
function drop(){if(queued)queued.removeAttribute("data-tap-queued");queued=null;clearInterval(timer);timer=0}
function check(){
if(!queued.isConnected||Date.now()-since>20000)return drop();
if(has(queued,"__reactProps$")){var button=queued;drop();button.click()}
}
addEventListener("click",function(event){
if(!event.isTrusted||!event.target.closest)return;
drop();
var button=event.target.closest("button");
if(!button||button.disabled||has(button,"__reactProps$"))return;
var listening=has(document,"_reactListening");
setTimeout(function(){
if(listening&&has(button,"__reactProps$"))return;
queued=button;since=Date.now();button.setAttribute("data-tap-queued","");timer=setInterval(check,60);
},0);
},true);
})()`;
