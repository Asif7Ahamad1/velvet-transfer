// Browser ICE emits both real candidates and end-of-candidates indicators.
export function iceSignal(candidate){
  if(!candidate || typeof candidate.candidate!=='string' || !candidate.candidate.trim())return null;
  return {type:'ice',candidate:candidate.candidate,sdpMid:candidate.sdpMid??null,sdpMLineIndex:candidate.sdpMLineIndex??null,usernameFragment:candidate.usernameFragment??null};
}
export function hasLocalCandidate(count,sdp){return count>0||typeof sdp==='string'&&/(?:^|\n)a=candidate:/m.test(sdp);}

// Only report candidate categories, never IPs, ports or mDNS names.
export function candidateCategory(candidate){
 const line=typeof candidate==='string'?candidate:candidate?.candidate;
 if(typeof line!=='string')return 'unknown';
 const type=/\btyp\s+(host|srflx|prflx|relay)\b/i.exec(line)?.[1]?.toLowerCase();
 const protocol=/^candidate:\S+\s+\d+\s+(udp|tcp)\b/i.exec(line)?.[1]?.toLowerCase();
 return type&&protocol?type+'/'+protocol:'unknown';
}
export function candidateInDescription(candidate,sdp){
 return typeof sdp==='string'&&sdp.split(/\r?\n/).some(line=>line==='a='+candidate);
}
