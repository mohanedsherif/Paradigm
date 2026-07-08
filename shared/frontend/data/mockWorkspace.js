export const mockWorkspace = {
  summary: [
    { label: 'Assets', value: '6', note: 'Across folders and projects' },
    { label: 'Ready', value: '4', note: 'Can be published to the gallery' },
    { label: 'Review', value: '2', note: 'Need tags, category, or approval' },
    { label: 'Featured', value: '3', note: 'Pinned for homepage and campaigns' }
  ],
  filters: {
    categories: ['Ceremony', 'Portrait', 'Stage Setup', 'Moodboard', 'Product', 'Tablescape'],
    photographers: ['Studio North', 'Lens Atelier', 'Internal Team']
  },
  folders: [
    {
      id: 'all',
      parentId: null,
      name: 'All Media',
      kind: 'root',
      assetCount: 6,
      children: [
        {
          id: 'photographers',
          parentId: 'all',
          name: 'Photographers',
          kind: 'section',
          assetCount: 4,
          children: [
            {
              id: 'studio-north',
              parentId: 'photographers',
              name: 'Studio North',
              kind: 'photographer',
              assetCount: 3,
              children: [
                {
                  id: 'studio-north-2026',
                  parentId: 'studio-north',
                  name: '2026',
                  kind: 'year',
                  assetCount: 3,
                  children: [
                    {
                      id: 'desert-ceremony',
                      parentId: 'studio-north-2026',
                      name: 'Desert Ceremony',
                      kind: 'event',
                      assetCount: 3,
                      children: [
                        {
                          id: 'desert-selected',
                          parentId: 'desert-ceremony',
                          name: 'Selected',
                          kind: 'stage',
                          assetCount: 1,
                          children: []
                        },
                        {
                          id: 'desert-final',
                          parentId: 'desert-ceremony',
                          name: 'Final',
                          kind: 'stage',
                          assetCount: 2,
                          children: []
                        }
                      ]
                    }
                  ]
                }
              ]
            },
            {
              id: 'studio-lens',
              parentId: 'photographers',
              name: 'Lens Atelier',
              kind: 'photographer',
              assetCount: 1,
              children: [
                {
                  id: 'studio-lens-2026',
                  parentId: 'studio-lens',
                  name: '2026',
                  kind: 'year',
                  assetCount: 1,
                  children: [
                    {
                      id: 'harbor-launch',
                      parentId: 'studio-lens-2026',
                      name: 'Harbor Launch',
                      kind: 'event',
                      assetCount: 1,
                      children: [
                        {
                          id: 'harbor-edited',
                          parentId: 'harbor-launch',
                          name: 'Edited',
                          kind: 'stage',
                          assetCount: 1,
                          children: []
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        },
        {
          id: 'projects',
          parentId: 'all',
          name: 'Projects',
          kind: 'section',
          assetCount: 2,
          children: [
            {
              id: 'winter-campaign',
              parentId: 'projects',
              name: 'Winter Campaign',
              kind: 'project',
              assetCount: 2,
              children: [
                {
                  id: 'winter-moodboard',
                  parentId: 'winter-campaign',
                  name: 'Moodboard',
                  kind: 'stage',
                  assetCount: 1,
                  children: []
                },
                {
                  id: 'winter-final-assets',
                  parentId: 'winter-campaign',
                  name: 'Final Assets',
                  kind: 'stage',
                  assetCount: 1,
                  children: []
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  assets: [
    {
      id: 'asset-001',
      folderId: 'desert-final',
      name: 'ceremony-sunset-wide.jpg',
      title: 'Sunset Ceremony Wide',
      category: 'Ceremony',
      project: 'Desert Ceremony',
      photographer: 'Studio North',
      shootDate: '2026-05-14',
      status: 'Ready',
      featured: true,
      sizeLabel: '8.4 MB',
      orientation: 'Landscape',
      description: 'Wide-angle hero frame showing the floral aisle, couple, and seated guests during sunset.',
      tags: ['sunset', 'ceremony', 'flowers', 'wide shot'],
      accent: 'linear-gradient(135deg, #c96a2b 0%, #f7c98d 52%, #81462e 100%)'
    },
    {
      id: 'asset-002',
      folderId: 'desert-selected',
      name: 'bridal-portrait-arch.jpg',
      title: 'Bridal Portrait At Arch',
      category: 'Portrait',
      project: 'Desert Ceremony',
      photographer: 'Studio North',
      shootDate: '2026-05-14',
      status: 'Needs Tags',
      featured: false,
      sizeLabel: '6.1 MB',
      orientation: 'Portrait',
      description: 'Bride framed under the floral arch with soft backlight and desert tones.',
      tags: ['portrait', 'bride', 'arch', 'backlight'],
      accent: 'linear-gradient(135deg, #6e4b5f 0%, #cfa2b5 48%, #f4d1b8 100%)'
    },
    {
      id: 'asset-003',
      folderId: 'harbor-edited',
      name: 'launch-stage-detail.jpg',
      title: 'Launch Stage Detail',
      category: 'Stage Setup',
      project: 'Harbor Launch',
      photographer: 'Lens Atelier',
      shootDate: '2026-03-09',
      status: 'Ready',
      featured: true,
      sizeLabel: '5.8 MB',
      orientation: 'Landscape',
      description: 'Stage detail featuring branded screens, podium lighting, and front-row tables.',
      tags: ['stage', 'branding', 'lighting', 'event setup'],
      accent: 'linear-gradient(135deg, #0a4d68 0%, #31a7c4 50%, #f0d49e 100%)'
    },
    {
      id: 'asset-004',
      folderId: 'winter-moodboard',
      name: 'winter-texture-board.png',
      title: 'Winter Texture Board',
      category: 'Moodboard',
      project: 'Winter Campaign',
      photographer: 'Internal Team',
      shootDate: '2026-01-27',
      status: 'Review',
      featured: false,
      sizeLabel: '2.7 MB',
      orientation: 'Square',
      description: 'Reference collage for styling, color cues, knit textures, and prop direction.',
      tags: ['moodboard', 'textures', 'winter', 'styling'],
      accent: 'linear-gradient(135deg, #20465a 0%, #6fb8cf 42%, #eff4f7 100%)'
    },
    {
      id: 'asset-005',
      folderId: 'winter-final-assets',
      name: 'hero-coat-closeup.jpg',
      title: 'Hero Coat Closeup',
      category: 'Product',
      project: 'Winter Campaign',
      photographer: 'Internal Team',
      shootDate: '2026-02-10',
      status: 'Ready',
      featured: true,
      sizeLabel: '4.2 MB',
      orientation: 'Portrait',
      description: 'Close crop of the hero coat with visible fabric grain and soft editorial lighting.',
      tags: ['fashion', 'coat', 'product', 'editorial'],
      accent: 'linear-gradient(135deg, #1a2531 0%, #677789 48%, #d8c7ba 100%)'
    },
    {
      id: 'asset-006',
      folderId: 'desert-final',
      name: 'guest-table-overhead.jpg',
      title: 'Guest Table Overhead',
      category: 'Tablescape',
      project: 'Desert Ceremony',
      photographer: 'Studio North',
      shootDate: '2026-05-14',
      status: 'Ready',
      featured: false,
      sizeLabel: '7.2 MB',
      orientation: 'Landscape',
      description: 'Top-down arrangement shot showing menus, florals, candles, and neutral linens.',
      tags: ['tablescape', 'decor', 'florals', 'overhead'],
      accent: 'linear-gradient(135deg, #7e5636 0%, #d2ac83 50%, #f7e8d6 100%)'
    }
  ],
  activity: [
    {
      id: 'activity-001',
      title: '45 final selects uploaded',
      detail: 'Studio North delivered the final desert ceremony set to OneDrive.',
      tone: 'blue'
    },
    {
      id: 'activity-002',
      title: '8 assets waiting for tags',
      detail: 'Review the Harbor Launch edits and finish project-level metadata.',
      tone: 'amber'
    },
    {
      id: 'activity-003',
      title: 'Winter Campaign marked ready',
      detail: 'Featured assets were approved for gallery publishing.',
      tone: 'green'
    }
  ]
};
