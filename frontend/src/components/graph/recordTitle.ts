import type { GraphNode } from '../../api/graphTypes'
import type { GraphView } from '../../lib/graphMerge'

export function recordTitle(node:GraphNode) {
  if(node.entity_kind==='orders'&&node.description)return node.description
  if(node.entity_kind==='sessions'&&node.description)return 'Website visit · '+node.description
  if(node.entity_kind==='contacts'&&node.description)return node.description
  return node.label.replace(/^demo_city_marker\s*·\s*/i,'').replace(/^Fictional Demo /,'')
}

export function orderItems(view:GraphView,node:GraphNode){
  if(node.entity_kind!=='orders')return ''
  const ids=new Set(view.edges.filter(e=>e.source===node.id&&e.relationship_type==='ORDER_CONTAINS_PRODUCT'&&e.confidence_status!=='rejected').map(e=>e.target))
  const names=view.nodes.filter(n=>ids.has(n.id)&&n.entity_kind==='products').map(recordTitle)
  return names.length>1?names[0]+' + '+(names.length-1)+' more':names[0]||''
}
