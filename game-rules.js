(()=>{
  const copyPlayers=players=>players.map(p=>({...p,h:[...p.h],d:[...p.d]}));
  const forcedCard=hand=>hand.includes(7)&&(hand.includes(5)||hand.includes(6))?hand.indexOf(7):-1;
  const validatePlay=(hand,index)=>Number.isInteger(index)&&index>=0&&index<hand.length&&(forcedCard(hand)<0||index===forcedCard(hand));
  const legalTargets=(players,actorIndex,card)=>players.filter(p=>p.alive&&!p.pr&&(card===4||p.i!==actorIndex)).map(p=>p.i);
  const validateIntent=(state,actorIndex,intent)=>{
    if(!state||!Array.isArray(state.pl)||!intent||!Number.isInteger(actorIndex)||!state.pl[actorIndex])return{ok:false,reason:'invalid-state'};
    const actor=state.pl[actorIndex];if(!actor.alive)return{ok:false,reason:'eliminated'};
    if(state.cur!==actorIndex)return{ok:false,reason:'not-your-turn'};
    if(intent.action==='draw')return Array.isArray(state.dk)&&state.dk.length>0&&actor.h.length===1?{ok:true}:{ok:false,reason:'cannot-draw'};
    if(intent.action==='play')return validatePlay(actor.h,intent.cardIndex)?{ok:true}:{ok:false,reason:'invalid-card'};
    return{ok:false,reason:'invalid-action'};
  };
  const applyCard=(state,{actorIndex,card,targetIndex=null,guess=null})=>{
    const pl=copyPlayers(state.pl),dk=[...state.dk],events=[],aside=state.aside;
    const actor=pl[actorIndex];if(!actor||!Number.isInteger(card)||card<1||card>8)return{ok:false,reason:'invalid-card'};
    const required=[1,2,3,4,6].includes(card);
    if(required){const legal=legalTargets(pl,actorIndex,card);if(!legal.includes(targetIndex))return{ok:false,reason:'invalid-target'};}
    const target=targetIndex===null?null:pl[targetIndex];
    const eliminate=p=>{if(p.alive){p.alive=0;p.ko=1;p.d.push(...p.h);p.h=[];events.push({type:'eliminated',playerIndex:p.i})}};
    if(card===1){if(!Number.isInteger(guess)||guess<2||guess>8)return{ok:false,reason:'invalid-guess'};events.push({type:'guess',playerIndex:actorIndex,targetIndex,guess,correct:target.h[0]===guess});if(target.h[0]===guess)eliminate(target)}
    else if(card===2)events.push({type:'peek',playerIndex:actorIndex,targetIndex,card:target.h[0]});
    else if(card===3){const a=actor.h[0],b=target.h[0],lower=a===b?null:a<b?actorIndex:targetIndex;events.push({type:'compare',playerIndex:actorIndex,targetIndex,actorCard:a,targetCard:b,eliminated:lower});if(lower!==null)eliminate(pl[lower])}
    else if(card===4){const discarded=target.h.pop();target.d.push(discarded);events.push({type:'discard',playerIndex:actorIndex,targetIndex,card:discarded});if(discarded===8)eliminate(target);else{const replacement=dk.length?dk.pop():aside;if(replacement)target.h.push(replacement);events.push({type:'replacement',playerIndex:actorIndex,targetIndex,card:replacement||null})}}
    else if(card===5){actor.pr=1;events.push({type:'protected',playerIndex:actorIndex})}
    else if(card===6){if(!actor.h.length||!target.h.length)return{ok:false,reason:'missing-hand'};[actor.h[0],target.h[0]]=[target.h[0],actor.h[0]];events.push({type:'swap',playerIndex:actorIndex,targetIndex})}
    else if(card===7)events.push({type:'no-effect',playerIndex:actorIndex});
    else if(card===8)eliminate(actor);
    return{ok:true,state:{...state,pl,dk,aside},events};
  };
  window.SakuraRules=Object.freeze({forcedCard,validatePlay,legalTargets,validateIntent,applyCard});
})();
