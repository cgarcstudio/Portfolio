# CGArc Studio website

A static site (HTML, CSS, JavaScript). Every text, image and link comes from `data/portfolio.json`.

## Product editor

`tools/editor.html` adds, edits, reorders and removes products without touching the JSON by hand.

1. Open it in **Chrome or Edge** (online at `/tools/editor.html`, or double-click the file).
2. Choose the site folder (the one with `index.html`). It saves straight into `data/portfolio.json`.
3. Put the product images in their folder first (e.g. `public/image/archviz/products/kitchen/k19/`), then pick that folder in the form: every image in it is added in number order. A file named `cover.*` becomes the card image. The picker opens in the right section's folder.
4. Commit and push in GitHub Desktop as usual.

Every save keeps the previous version under "Backups" (in that browser, last 40). The tool never talks to GitHub or the live site.

## Editing content

- `site.hero` — headline, text, buttons, background video (`public/video/hero.mp4`) and the poster image shown while it loads.
- `site.divisions` — the studios shown on the home page (Courses, Game Assets, ArchViz). To add a new one, copy a block, give it a new `id`, `accent` color and `categories`, and give projects that `category`.
- `site.stores`, `site.contact`, `site.nav` — marketplace links, email and social links, menu.
- `projects` — every course, asset pack, ArchViz collection and model. `category` decides where it appears.

## Image folders

One folder per division, named like the division's `id`:

| Folder | What is in it |
|---|---|
| `public/image/courses/` | `covers/` card images, `products/<course>/preview01.webp …` |
| `public/image/gameassets/` | `covers/` card images, `products/<pack>/preview01.webp …` |
| `public/image/archviz/` | `covers/` collection images, `products/<collection>/<model>/preview01.webp …` (the collection folder has the collection's name: `kitchen`, `lighting`, `childroom`, `kitchenappliance` …) |
| `public/image/personal/` | `<project>/cover.webp`, `preview01.webp …` |

Site-wide images stay in `hub/` (home page), `banners/` and `team/`.

## Images with fixed names

Replace a file with a new one of the same name to update it:

- `public/video/hero.mp4` — home page background video (keep it under about 6 MB)
- `public/image/hub/hero_poster.webp` — still image shown while the video loads
- `public/image/hub/division_courses.webp`, `division_gameassets.webp`, `division_archviz.webp`, `division_personal.webp` — the four panels under "What we make"
- `public/image/team/saeid_abbasi.webp` — team photo, square (800 × 800) (each person in `site.team` has a `photo` path)

## Page banners

The strip behind the title at the top of each section page. The site darkens and blurs it, so detail does not matter.

- Size: **1920 × 384 px** (5:1), `.webp`, under about 200 KB.
- The left third sits under the title and gets darkest; keep the main subject in the middle and right.
- On a full-width desktop screen the banner shows whole; when a title or text is long, or on phones, the edges are cropped, so keep the subject in the middle.

Put the files in `public/image/banners/` with these names (the paths are also in the JSON as `banner`):

- `banner_courses.webp`, `banner_gameassets.webp`, `banner_archviz.webp`, `banner_personal.webp` — the four section pages
- `banner_about.webp` — About page
- `banner_archviz_childroom.webp`, `banner_archviz_decoration.webp`, `banner_archviz_furniture.webp`, `banner_archviz_kitchen.webp`, `banner_archviz_kitchenappliance.webp`, `banner_archviz_lighting.webp`, `banner_archviz_technology.webp` — the ArchViz collection pages

Until a banner file exists, the page uses the section's cover image instead, so you can add them one by one.

## Team

`site.team` is a list. The easiest way: open the editor (`tools/editor.html`) → **Site content → اعضای تیم** → «+ عضو جدید». By hand: copy the whole block for a new person and change `name`, `role`, `photo`, `bio`, `facts` and `software`. Without a photo the site shows the person's initials.

## Google search

- `sitemap.xml` lists every page for Google. The editor rewrites it on each save, so new products are added by themselves. If you edit `portfolio.json` by hand, open the editor and save once.
- `robots.txt` lets search engines read the site, keeps `tools/` (the editor) out, and points to the sitemap.
- Each page sets its own title, description, canonical address and breadcrumbs from the JSON text. `site.seo` holds the site address (`https://cgarc.xyz`), the home page description and the default share image; edit them in the editor under **Site content → جستجوی گوگل**.
- Google Search Console: the domain `cgarc.xyz` is verified with a TXT record at Namecheap. Keep that record.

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
      "public/image/personal/character_study/preview01.webp",
      "public/image/personal/character_study/preview02.webp"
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
