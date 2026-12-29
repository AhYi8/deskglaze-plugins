import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8')
const state = (expanded, v={}) => ({
  version:1, rev:expanded?2:1, expanded, width:expanded?480:140, height:expanded?160:32,
  activities:[{id:'workbench',text:'RAM'}], focus:':tools',
  surface:{motion:1,chrome:1,page:'home',top:40,header:36,
    pages:[{kind:'home',selected:true}],parts:[{w:140,h:32,kind:'home'}],dots:[],
    idle:['10:20'],data:{clock:'10:20'},...v}
})

test('the custom island animates a canvas without media access or timers',()=>{
  let render, frame
  const desk={settings:{},lang:'en',on(){},islandHost:{onChange:f=>render=f,render:f=>frame=f}}
  vm.runInNewContext(read('examples/plugins/island-custom/main.js'),{desk})
  render(state(false))
  const icon=frame.layers[0]
  assert.equal(icon.w,20)
  assert.ok(frame.transition.close.ms>0)
  render(state(true))
  assert.equal(frame.layers[0].id,icon.id)
  assert.equal(frame.layers[0].y,40+36+8)
  assert.equal(frame.controls[0].y,8)
  assert.equal(frame.controls[0].bind,'timer.300')
  for(const surface of [{motion:undefined},{sensor:{w:120}},{alert:{}},{parts:[{canvas:true}]}]){
    render(state(false,surface))
    assert.equal(frame.layers,undefined)
  }
})

test('both handbooks give the same runnable transition example',()=>{
  const snippets=['writing.md','writing.en.md'].map(file=>{
    const sections=read('docs/'+file).split('```js').slice(1).map(s=>s.split('```')[0])
    return sections.find(s=>s.includes('frame.transition ='))
  })
  assert.ok(snippets[0])
  assert.equal(snippets[0],snippets[1])
  for(const expanded of [false,true]){
    const frame={rev:1}
    vm.runInNewContext(snippets[0],{s:state(expanded),frame})
    assert.equal(frame.layers[0].id,'clock')
    assert.equal(frame.layers[0].w,expanded?32:20)
  }
})
