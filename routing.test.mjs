import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route} from './answers.mjs'
test('无播放要求时默认回答，不按歌名、平台或疑问词猜点歌',()=>{
 for(const text of ['你好','我今天心情很差','东莞','帮我想个名字','来个笑话','说详细一点','用粤语再讲一遍','周杰伦的歌','明日方舟的海月','推荐一首周杰伦的歌','推荐几首歌','帮我搜一下晴天','搜一下周杰伦的歌','在B站搜一下攻略','B站的音乐','找一个好玩的游戏','来一首诗','这首歌谁唱的','播放量最高的是哪首','下一首是什么歌','放假去哪玩','有没有现场版','我想听听你的意见','我想听一个故事','不要播放晴天','你能不能推荐一首歌','播放列表怎么打开','继续说','网易云音乐']){
  assert.deepEqual(route('大肥鱼，'+text),{question:text},text)
  assert.deepEqual(route(text,{},false),{},text)
 }
})
test('明确要求才点歌，保留说明句和歌名里的疑问语气',()=>{
 for(const text of ['帮我点一首晴天','播放周杰伦的你好吗','我要听明日方舟的海月','下一首放晴天','给我放一首歌','点歌晴天','想听晴天','来首晴天','放晴天'])assert.ok(route(text).query,text)
 assert.equal(route('播放周杰伦的你好吗').query,'播放周杰伦的你好吗')
 assert.equal(route('能帮我放一首晴天吗').query,'放一首晴天')
 assert.equal(route('切歌').command,'!x')
 assert.equal(route('换成现场版').change.kind,'现场')
 assert.equal(route('再换一个',{},true,false).question,'再换一个')
})
