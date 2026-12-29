export function heatColour(value:number, max:number) {
  if (!value) return '#a1acba'
  return ['#ffcca5','#ff9a60','#fa692c','#dd4016','#a91912'][Math.min(4,Math.floor(5*value/max))]
}
