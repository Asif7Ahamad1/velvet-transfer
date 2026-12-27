// The challenge token is only available after the widget's verified callback.
export function pairingReady(config, captchaToken, busy, validInput){
  return Boolean(config && validInput && !busy && (!config.captchaRequired || (typeof captchaToken==='string' && captchaToken.length>0)));
}
