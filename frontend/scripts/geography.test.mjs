import { test } from 'node:test'
import assert from 'node:assert/strict'
import { project, validPosition, parseBoundary, fitPositions } from '../src/lib/geography.ts'

test('all layers use longitude/latitude order; Bengaluru and the national extent fit', () => {
  const [x,y]=project([77.5912997,12.9791198])
  assert.ok(x>290&&x<300&&y>550&&y<570)
  for(const point of [[68.1,6.75],[97.42,37.1],[93.94,6.75],[72.1,8.2]]){
    const p=project(point);assert.ok(p[0]>=0&&p[0]<=900&&p[1]>=0&&p[1]<=760)
  }
  assert.equal(validPosition(NaN,12),false)
  assert.equal(validPosition(12,77),false)
})
// Abstract parser fixture only. Never displayed or shipped as a country boundary.
const ring=[[70,10],[71,10],[71,11],[70,11],[70,10]]
const feature={id:'parser-fixture',geometry:{type:'Polygon',coordinates:[ring]}}
test('parser preserves rings and disconnected multipolygon parts; rejects corrupt geometry',()=>{
  const parsed=parseBoundary({type:'FeatureCollection',features:[{...feature,geometry:{type:'MultiPolygon',coordinates:[[ring],[ring]]}}]})
  assert.equal((parsed[0].path.match(/M/g)||[]).length,2)
  assert.equal(parsed[0].positions.length,10)
  for(const input of [null,{type:'FeatureCollection',features:[]},{type:'FeatureCollection',features:[{...feature,geometry:{type:'Point',coordinates:[70,10]}}]},{type:'FeatureCollection',features:[{...feature,geometry:{type:'Polygon',coordinates:[ring.slice(0,4)]}}]},{type:'FeatureCollection',features:[feature,feature]}])assert.throws(()=>parseBoundary(input))
})
test('fit contains all selected points and reset does not fabricate positions',()=>{
  const points=[[100,200],[700,650]], view=fitPositions(points)
  for(const [x,y]of points){assert.ok(x*view.k+view.x>=0&&x*view.k+view.x<=900);assert.ok(y*view.k+view.y>=0&&y*view.k+view.y<=760)}
  assert.deepEqual(fitPositions([]),{x:0,y:0,k:1})
  assert.ok(fitPositions([[300,550]]).k>1)
})
