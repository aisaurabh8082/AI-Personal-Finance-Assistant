import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

export const root = fileURLToPath(new URL('.', import.meta.url))
export const work = join(root,'work')
export const videos = join(root,'videos')
const video = join(videos,'ai-personal-finance-assistant-demo.mp4')
const tool = name => {
  const local = join(root,'node_modules','@'+name+'-installer','win32-x64',name+'.exe')
  return process.env[name.toUpperCase()+'_PATH'] || (existsSync(local) ? local : name)
}
function run(name, args) {
  const result = spawnSync(tool(name),args,{encoding:'utf8',cwd:work,windowsHide:true})
  if (result.status !== 0) throw Error(name+' failed: '+(result.stderr || result.error).toString().slice(-650))
  return result.stdout
}

export async function capture(page, dry) {
  mkdirSync(work,{recursive:true})
  const frames = [], chapters = []
  const cdp = await page.context().newCDPSession(page)

  if (!dry) {
    run('ffmpeg',['-version'])
    run('ffprobe',['-version'])
    cdp.on('Page.screencastFrame', ({sessionId,data,metadata}) => {
      void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
      const time = metadata.timestamp
      if (metadata.deviceWidth !== 1920 || metadata.deviceHeight !== 1080) return

      const file = 'screen-'+String(frames.length).padStart(6,'0')+'.jpg'
      writeFileSync(join(work,file),Buffer.from(data,'base64'))
      frames.push({file,time,hold:0})
    })
    await cdp.send('Page.startScreencast',{format:'jpeg',quality:94,maxWidth:1920,maxHeight:1080})
  }
  return {
    chapter(title) {
      console.log('Chapter', chapters.length+1, title)
      chapters.push({title,index:frames.length})
    },
    async hold(seconds) {
      if (dry) return
      // Let the browser render the settled state, then extend its reading time in the edit.
      await page.waitForTimeout(230)
      assert(frames.length, 'No Chromium screencast frames')
      frames.at(-1).hold += seconds
    },
    async stop() {
      if (dry) return
      await cdp.send('Page.stopScreencast')
      assert(frames.length > 300)
      writeFileSync(join(work,'timeline.json'),JSON.stringify({frames,chapters}))
      console.log('Recorded',frames.length,'live Chromium frames')
    }
  }
}

export function encode() {
  mkdirSync(videos,{recursive:true})
  const {frames,chapters} = JSON.parse(readFileSync(join(work,'timeline.json')))
  // Preserve real motion, shorten idle gaps, and distribute the reading budget among captions.
  const motion = frames.map((f,i)=>Math.max(.04,Math.min(.26,(frames[i+1]?.time ?? f.time+.04)-f.time)))
  const total = motion.reduce((a,b)=>a+b,0)
  const scale = Math.min(1,360/total)
  const factor = (735-total*scale)/frames.reduce((a,b)=>a+b.hold,0)
  let elapsed = 0
  const lines = ['ffconcat version 1.0']
  for (const [i,f] of frames.entries()) {
    f.start = elapsed
    const duration = Math.max(.04,scale*motion[i])+f.hold*factor
    // Repeat stills so seeking within a reading pause lands on the same image.
    const count=Math.ceil(duration/0.75)
    for(let n=0;n<count;n++)lines.push('file '+f.file,'duration '+(duration/count).toFixed(6))
    elapsed += duration
  }
  lines.push('file '+frames.at(-1).file)
  writeFileSync(join(work,'edit.txt'),lines.join('\n')+'\n')
  const meta = [';FFMETADATA1','title=AI Personal Finance Assistant']
  for (const [i,c] of chapters.entries()) {
    const next = chapters[i+1]
    const start = Math.round(frames[c.index].start*1000)
    const end = Math.round((next ? frames[next.index].start : elapsed)*1000)
    assert(end>start)
    meta.push('[CHAPTER]','TIMEBASE=1/1000','START='+start,'END='+end,'title='+c.title)
    console.log(Math.floor(start/60000)+':'+String(Math.floor(start/1000)%60).padStart(2,'0'),c.title)
  }
  writeFileSync(join(work,'chapters.txt'),meta.join('\n')+'\n')
  console.log('Encoding',frames.length,'frames with',factor.toFixed(2),'reading scale')
  run('ffmpeg',['-v','error','-y','-f','concat','-safe','0','-i','edit.txt','-i','chapters.txt','-map','0:v:0',
    '-map_metadata','1','-map_chapters','1','-vsync','vfr','-c:v','libx264','-bf','0','-g','90','-threads','4','-preset','veryfast',
    '-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','-an',video])
  const info=JSON.parse(run('ffprobe',['-v','error','-show_format','-show_streams','-show_chapters','-of','json',video]))
  const stream=info.streams[0]
  assert.equal(stream.width,1920)
  assert.equal(stream.height,1080)
  assert.equal(stream.codec_name,'h264')
  assert(+info.format.duration>=600 && +info.format.duration<=900)
  assert(Math.abs(Number(info.format.duration)-elapsed)<0.2)
  assert.deepEqual(info.chapters.map(c=>c.tags.title),chapters.map(c=>c.title))
  run('ffmpeg',['-v','error','-xerror','-i',video,'-f','null','-'])
  writeFileSync(join(work,'verified.json'),JSON.stringify(info,null,2))
  console.log('Verified',video,statSync(video).size,'bytes',info.format.duration,'seconds')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) encode()
