import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PhotoGallery from '../src/components/PhotoGallery'
import { LocaleProvider } from '../src/components/Localized'
import type { GalleryAlbum } from '../src/lib/gallery'
const album: GalleryAlbum = {id:1,slug:'fixture',title:'',date:'2025-01-17',description:'',photos:[{id:1,src:'/fixture.png',display:'/fixture.png',thumbnail:'/fixture.png',width:640,height:800,alt:'Fixture',caption:'',video:false}]}
const render = (data: GalleryAlbum[], locale: 'en'|'zh-CN' = 'zh-CN') => renderToStaticMarkup(h(LocaleProvider,{locale},h(PhotoGallery,{albums:data})))
test('new gallery uses revised copy, real counts and no invented empty captions or settings',()=>{
 const html=render([album])
 assert.doesNotMatch(html,/多数时候是我在里面|不是每个周五都有/)
 assert.match(html,/过往的周五/)
 assert.match(html,/一共攒了 1 期/)
 assert.doesNotMatch(html,/没写字|没记参数|No caption|No settings|@i18n:/)
 assert.match(render([album],'en'),/1 set since January 17, 2025/)
 assert.doesNotThrow(()=>render([{...album,date:''}]))
})
test('film metadata omits digital readings; video-only albums remain accessible in the archive',()=>{
 const film={...album,photos:[{...album.photos[0],exposure:{medium:'film' as const,camera:'Fixture Camera',filmStock:'Fixture Film',iso:400,shutter:'1/125',aperture:'2.8'}}]}
 const html=render([film])
 assert.match(html,/Fixture Camera/)
 assert.match(html,/Fixture Film/)
 assert.doesNotMatch(html,/1\/125|ƒ\/2.8|>400</)
 const video=render([{...album,photos:[{...album.photos[0],video:true}]}])
 assert.match(video,/ff-row/)
 assert.doesNotMatch(video,/暂时还没有记录/)
})

test('end credits merge confirmed aliases within each role',()=>{
 const names=['FurryPorridge','稀饭','熙帆','XwHuan14708','妄欢','完蛋了我忘了(╥_╥)','Mr_Qingning']
 const data=names.map((name,index)=>({...album,id:index+1,slug:`fixture-${index}`,description:`🥩 @${name}\n📷 @${name}`}))
 const html=render(data).split('class="ff-thanks"')[1].split('class="ff-end-legal"')[0]
 assert.doesNotMatch(html,/FurryPorridge|稀饭|XwHuan14708|完蛋了我忘了/)
 for(const name of ['熙帆','妄欢','Mr_Qingning']) assert.equal(html.split(`>${name}</span>`).length-1,2)
})

test('contact sheet shows the latest six stills, linked photographer and actual exposure', () => {
  const photos = Array.from({ length: 7 }, (_, i) => ({
    ...album, id: i + 1, slug: 'issue-' + i, date: '2025-01-0' + (i + 1),
    photos: [{
      ...album.photos[0], id: i + 1, display: '/issue-' + i + '.jpg',
      photographers: [{ id: 1, name: 'A Lee', url: 'https://example.com/lee' }],
      exposure: { medium: 'digital' as const, camera: 'Camera A', aperture: 'F/2.8', iso: 200 },
    }],
  }))
  const video = { ...album, id: 8, date: '2025-01-08', photos: [{ ...album.photos[0], video: true }] }
  const html = render([...photos, video], 'en')
  const sheet = html.split('class="print-room"')[1].split('<dialog')[0]
  assert.equal(sheet.match(/aria-pressed=/g)?.length, 6)
  assert.match(sheet, /src="\/issue-6.jpg"[^>]+aria-hidden="false"/)
  assert.doesNotMatch(sheet, /issue-0.jpg|@i18n:/)
  assert.match(sheet, /href="https:\/\/example.com\/lee"/)
  assert.match(sheet, /Camera A/)
  assert.match(sheet, /ƒ\/2.8/)
  assert.equal(html.match(/class="ff-row"/g)?.length, 8)
})
