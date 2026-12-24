import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {install,valid,name} from './tsbot-install.mjs'
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'tsbot-test-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 return dir
}
test('reject corrupt offline file before extracting and clean staging',async t=>{
 const base=await setup(t),path=join(base,'broken.zip')
 await writeFile(path,'not a zip')
 await assert.rejects(install(base,path,()=>{}),/SHA-256/)
 assert.deepEqual(await readdir(base),['broken.zip'])
})
test('do not replace existing data on incomplete installation',async t=>{
 const base=await setup(t),root=join(base,name),file=join(root,'tsbot.env')
 await mkdir(root)
 await writeFile(file,'keep')
 await assert.rejects(install(base),/已有同名目录/)
 assert.equal(await readFile(file,'utf8'),'keep')
})
test('marker alone cannot pass validation',async t=>{
 const root=await setup(t)
 await writeFile(join(root,'.fish-ready'),'test')
 assert.equal(await valid(root),false)
})
if(process.env.FISH_TEST_PLAYER){
 const base=process.env.FISH_TEST_PLAYER,root=join(base,name)
 test('component installation is reused without downloading',async()=>{
   assert.equal(await valid(root),true)
   const lines=[]
   await install(base,'unused',msg=>lines.push(msg))
   assert.match(lines.join(''),/保留现有设置/)
 })
}
