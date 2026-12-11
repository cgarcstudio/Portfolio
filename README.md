# CGArc Studio website

A static site (HTML, CSS, JavaScript). Every text, image and link comes from `data/portfolio.json`.

## Editing content

- `site.hero` — headline, text, buttons, background video (`public/video/hero.mp4`) and the poster image shown while it loads.
- `site.divisions` — the studios shown on the home page (Courses, Game Assets, ArchViz). To add a new one, copy a block, give it a new `id`, `accent` color and `categories`, and give projects that `category`.
- `site.stores`, `site.contact`, `site.nav` — marketplace links, email and social links, menu.
- `projects` — every course, asset pack, ArchViz collection and model. `category` decides where it appears.

## Images with fixed names

Replace a file with a new one of the same name to update it:

- `public/video/hero.mp4` — home page background video (keep it under about 6 MB)
- `public/image/hub/hero_poster.webp` — still image shown while the video loads
- `public/image/hub/division_courses.webp`, `division_gameassets.webp`, `division_archviz.webp`, `division_personal.webp` — the four panels under "What we make"
- `public/image/team/seid_abbasi.webp` — team photo (each person in `site.team` has a `photo` path)

## Team

`site.team` is a list. Copy the whole block for a new person and change `name`, `role`, `photo`, `bio`, `facts` and `software`.

## Labels inside the JSON file

JSON has no comments. Lines like `"_note": "--- ArchViz Lighting ---"` mark where each group starts; the site ignores them. Keep new items inside the right group, newest at the top: the home page shows the first four of each division.

## Personal projects

Add an entry under `--- Personal Projects ---` with `"category": "personal"`. Its page shows the title, the image gallery and the text below, with no buy panel. `personal_01` (Stylized Fighter Plane) is a sample to copy or edit:

```json
{
  "id": "personal_02",
  "title": "Character study",
  "category": "personal",
  "type": "Personal project",
  "image": "public/image/personal/character_study/cover.webp",
  "url": "product.html?id=personal_02",
  "details": {
    "page_title": "Character study",
    "page_subtitle": "Blender, sculpt and render",
    "gallery": [
      "public/image/personal/character_study/01.webp",
      "public/image/personal/character_study/02.webp"
    ],
    "video_link": "",
    "overview": [
      { "type": "paragraph", "content": "Text under the images. Leave the list empty for images only." }
    ]
  }
}
```

## Pages

- `index.html` — home
- `division.html?id=courses` — one studio (courses, gameassets, archviz, or any new id)
- `category.html?id=lighting` — one ArchViz collection
- `product.html?id=8` — one course or asset pack
- `game.html` and `arch.html` forward to the new pages so old links keep working.

## Browser cache

Every page loads `css/style.css?v=3` and `js/...?v=3`. When the CSS or JavaScript changes, raise the number in all five HTML files (`?v=3`, ...) so visitors' browsers fetch the new files. `data/portfolio.json` is always checked for changes, so content edits show up without this.
