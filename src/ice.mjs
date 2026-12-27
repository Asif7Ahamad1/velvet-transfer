// Browser ICE emits both real candidates and end-of-candidates indicators.
export function iceSignal(candidate){
  if(!candidate || typeof candidate.candidate!=='string' || !candidate.candidate.trim())return null;
  return {type:'ice',candidate:candidate.candidate,sdpMid:candidate.sdpMid??null,sdpMLineIndex:candidate.sdpMLineIndex??null,usernameFragment:candidate.usernameFragment??null};
}
export function hasLocalCandidate(count,sdp){return count>0||typeof sdp==='string'&&/(?:^|\n)a=candidate:/m.test(sdp);}
