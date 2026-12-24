// Both the account helper and the audio worker validate the same preset.
export function preset(kbps){
 switch(kbps){
  case 64:return {kbps,level:'standard',br:128000}
  case 96:return {kbps,level:'exhigh',br:320000}
  case 160:case 192:return {kbps,level:'lossless',br:320000}
  default:return {kbps:128,level:'exhigh',br:320000}
 }
}
export function gain(volume){
 return Number.isInteger(volume)&&volume>=0&&volume<=100?volume/100:0.45
}
