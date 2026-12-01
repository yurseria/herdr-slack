// Slack 데스크톱 앱의 테마 정의(웹 클라이언트 번들 zTtO·eG5E 모듈과 테마 CSS)에서 옮긴 값.
//   PALETTES[light|dark][팔레트][명암]  "--dt_color-plt-<팔레트>-<명암>" 의 색. 라이트+어두운 사이드바는 light 를 쓴다.
//   SLACK_THEME_GROUPS                  기본 테마 묶음. 테마마다 역할별 팔레트, 밝기(1~6), 더 어두운 사이드바 기본값.
//                                       useCustomHex 인 테마(시력 보조)는 custom 색을 그대로 쓴다.
export const PALETTES = {"light":{"gray":{"0":"#F8F8F8","5":"#EAEAEA","10":"#D7D7DA","20":"#CBCCCF","30":"#B5B5BA","40":"#9A9A9F","50":"#7C7A7F","60":"#5E5D60","70":"#454447","80":"#333133","90":"#262426","100":"#1D1C1D"},"tomato":{"0":"#FFEBEB","5":"#FFD6D5","10":"#FFC2BE","20":"#FE9C92","30":"#F77C69","40":"#ED6246","50":"#DE4E2B","60":"#C73C1C","70":"#AD2E12","80":"#92220C","90":"#781A09","100":"#611307"},"paprika":{"0":"#FFF0EB","5":"#FBDFD5","10":"#F4C9B9","20":"#E8A991","30":"#DE8969","40":"#DC724B","50":"#D65D30","60":"#CC4B1B","70":"#BB3C0C","80":"#A23004","90":"#842500","100":"#611B00"},"tangerine":{"0":"#FFEDE5","5":"#FFE3D6","10":"#FED4BE","20":"#FBB895","30":"#F89B6C","40":"#F28045","50":"#E96825","60":"#DC540C","70":"#C84600","80":"#AC3D00","90":"#8B3200","100":"#662500"},"campfire":{"0":"#FFF2E0","5":"#FDE2BE","10":"#FBCC91","20":"#F6B465","30":"#ED9027","40":"#DE7A0D","50":"#CF6C02","60":"#BC6000","70":"#A35200","80":"#864300","90":"#683400","100":"#4D2600"},"honeycomb":{"0":"#FCF2D9","5":"#FDE3AA","10":"#FFD57E","20":"#F4C360","30":"#ECB22E","40":"#E19B06","50":"#D38D00","60":"#C07F00","70":"#A86E00","80":"#8E5B00","90":"#734900","100":"#593900"},"sunflower":{"0":"#FFFAE0","5":"#FFF4B8","10":"#FFEC81","20":"#FFD738","30":"#FFC600","40":"#F1B900","50":"#DEA900","60":"#C79600","70":"#AA8000","80":"#8B6800","90":"#6B5000","100":"#4D3900"},"grass":{"0":"#F4FFDB","5":"#E5F5B8","10":"#D2EB8C","20":"#B4D758","30":"#9BC339","40":"#85AF26","50":"#729C1A","60":"#608813","70":"#50740E","80":"#40600A","90":"#324C08","100":"#243806"},"cilantro":{"0":"#F0FFE9","5":"#D7F5C8","10":"#C0ECAA","20":"#94D874","30":"#6FC54A","40":"#50B12A","50":"#379E15","60":"#228B07","70":"#137700","80":"#0B6400","90":"#045100","100":"#003D00"},"mojito":{"0":"#E9FFEC","5":"#D0F6D7","10":"#B8EEC2","20":"#87DC9B","30":"#60CA7E","40":"#43B868","50":"#2FA659","60":"#22954D","70":"#1A8343","80":"#1A713C","90":"#185F34","100":"#004522"},"jade":{"0":"#E3FFF3","5":"#C3F6E0","10":"#A5EDCE","20":"#74DBAF","30":"#4CC894","40":"#2EB67D","50":"#20A271","60":"#178F65","70":"#007A5A","80":"#0E674D","90":"#0C5340","100":"#0A4032"},"aquarium":{"0":"#E3FFFF","5":"#C5F6F7","10":"#A9EDEF","20":"#78D7DD","30":"#53BFC9","40":"#37A8B6","50":"#2392A2","60":"#167D8E","70":"#0D6A7B","80":"#085867","90":"#054753","100":"#033640"},"lagoon":{"0":"#E3F8FF","5":"#C1F0FE","10":"#9FE8FD","20":"#67D7F8","30":"#36C5F0","40":"#1CB6EB","50":"#0E9DD3","60":"#0487BE","70":"#0071A4","80":"#0B527B","90":"#1C405F","100":"#0D2E45"},"ocean":{"0":"#E6F5FE","5":"#C2E6FD","10":"#9ED6FA","20":"#73BDF3","30":"#54A9EA","40":"#3B97DD","50":"#2985CD","60":"#1B74B9","70":"#1264A3","80":"#0B4C8C","90":"#093A73","100":"#122A59"},"indigo":{"0":"#F0F3FC","5":"#DCE3FA","10":"#C8D4F8","20":"#A0B3F3","30":"#7D95EB","40":"#5F7BE1","50":"#4864D2","60":"#3651C0","70":"#2840A9","80":"#1E328F","90":"#112377","100":"#091861"},"aubergine":{"0":"#F9EDFF","5":"#F6E4FF","10":"#F4DAFF","20":"#EABDFB","30":"#DF9FF4","40":"#D389E7","50":"#C474D3","60":"#A350AF","70":"#83388A","80":"#611F69","90":"#4A154B","100":"#39063A"},"sangria":{"0":"#FFF0F6","5":"#FAE1EC","10":"#F6D2E2","20":"#EDB4CE","30":"#E296B9","40":"#D378A3","50":"#C05B8C","60":"#B4497E","70":"#943364","80":"#7C2852","90":"#5E1237","100":"#4D0025"},"flamingo":{"0":"#FFE8EF","5":"#FFD6E4","10":"#FFC4D9","20":"#FFA3C2","30":"#FF81AA","40":"#FA5F90","50":"#EF3E75","60":"#E01E5A","70":"#C01343","80":"#9E0B2E","90":"#7B041C","100":"#59000F"},"rose":{"0":"#FFE8EA","5":"#FFDDE0","10":"#FFD1D6","20":"#FFB6BD","30":"#FA9DA6","40":"#FA7C86","50":"#F2606A","60":"#D9454D","70":"#BB2C33","80":"#921D21","90":"#790A0D","100":"#590001"},"horchata":{"0":"#F4EDE4","5":"#ECDECC","10":"#E3CEB5","20":"#D1B18B","30":"#BF9668","40":"#AE7F4D","50":"#9C6C39","60":"#8A5B2A","70":"#784C1F","80":"#663F18","90":"#543312","100":"#42280D"}},"dark":{"gray":{"0":"#101214","5":"#1A1D21","10":"#212428","20":"#323538","30":"#414549","40":"#5A5E63","50":"#797C81","60":"#9A9B9E","70":"#B9BABD","80":"#D1D2D3","90":"#E0E0E0","100":"#F8F8F8"},"tomato":{"0":"#350803","5":"#5A1005","10":"#6E1507","20":"#821D0B","30":"#A22B14","40":"#B5381E","50":"#D05038","60":"#D86555","70":"#DF847C","80":"#E7A7A2","90":"#EFC2C0","100":"#F7E0E0"},"paprika":{"0":"#380D00","5":"#571500","10":"#731D02","20":"#8D2707","30":"#A63713","40":"#AE4422","50":"#C15E3C","60":"#D07658","70":"#D2927C","80":"#DDAD9E","90":"#EBCAC0","100":"#F7E5E0"},"tangerine":{"0":"#381000","5":"#5C1D00","10":"#7A2500","20":"#982E00","30":"#B43E08","40":"#BF4D1A","50":"#D56A37","60":"#DA8056","70":"#E4A07F","80":"#E7B9A1","90":"#F0D0C1","100":"#F7E3DA"},"campfire":{"0":"#321600","5":"#4B2200","10":"#612C00","20":"#7B3A00","30":"#954700","40":"#A45001","50":"#BF650A","60":"#CC771F","70":"#DC9D56","80":"#E1B27B","90":"#EBCFAB","100":"#F6E8D5"},"honeycomb":{"0":"#361E00","5":"#4D2C00","10":"#693F00","20":"#7C4C00","30":"#9B6100","40":"#AA6C00","50":"#C48305","60":"#CD9625","70":"#DCAC52","80":"#E6BC6B","90":"#EDD199","100":"#F4E9CE"},"sunflower":{"0":"#2F1E00","5":"#4C3400","10":"#674800","20":"#7E5800","30":"#A07300","40":"#B38200","50":"#D29C00","60":"#DEA700","70":"#E6BE30","80":"#E6D16E","90":"#EEE1A6","100":"#F7F0D5"},"grass":{"0":"#152203","5":"#213405","10":"#2A4206","20":"#355009","30":"#47680D","40":"#557712","50":"#6E941F","60":"#80A52E","70":"#9DBE4B","80":"#B7CF77","90":"#D1E2A6","100":"#EAF5D0"},"cilantro":{"0":"#102310","5":"#123111","10":"#164012","20":"#0F5005","30":"#1D670B","40":"#2B7616","50":"#45922A","60":"#5DA442","70":"#81BC69","80":"#A5CF94","90":"#C3E1B7","100":"#E5F4DE"},"mojito":{"0":"#00240F","5":"#0A3319","10":"#0D401F","20":"#105D2C","30":"#187439","40":"#218242","50":"#369D56","60":"#4DAD68","70":"#73C487","80":"#9CD4A9","90":"#BBE4C4","100":"#DDF6E2"},"jade":{"0":"#05241B","5":"#063225","10":"#083F2E","20":"#00553D","30":"#106F4D","40":"#177E56","50":"#259B69","60":"#3DAA7C","70":"#63C29A","80":"#8DD2B5","90":"#B0E4CE","100":"#D8F5E9"},"aquarium":{"0":"#011C23","5":"#03313A","10":"#053C48","20":"#084956","30":"#0F5F6E","40":"#196F7E","50":"#2C8E9B","60":"#43A1AB","70":"#66BEC4","80":"#90D1D4","90":"#B2E3E4","100":"#D8F5F5"},"lagoon":{"0":"#001A2D","5":"#002F4B","10":"#003D61","20":"#004D76","30":"#036696","40":"#0A77A7","50":"#1699CA","60":"#2BA5CE","70":"#58BDDE","80":"#87CCE3","90":"#AEDDEC","100":"#D8EEF6"},"ocean":{"0":"#081536","5":"#062755","10":"#073368","20":"#0B4379","30":"#135795","40":"#1E64A5","50":"#307EC0","60":"#448DCC","70":"#63A5DB","80":"#88BBE2","90":"#B0D3ED","100":"#DBEBF6"},"indigo":{"0":"#040B3D","5":"#0A165A","10":"#12206C","20":"#19297F","30":"#263B9C","40":"#3349AB","50":"#4D65C5","60":"#657ACE","70":"#899BDC","80":"#ABB7E1","90":"#C7CEEB","100":"#E4E8F4"},"aubergine":{"0":"#200221","5":"#300C31","10":"#431349","20":"#5F2565","30":"#7D3986","40":"#9652A2","50":"#B26EC3","60":"#BC80CE","70":"#CFA1DE","80":"#D8BAE1","90":"#E3CEEB","100":"#EFE1F5"},"sangria":{"0":"#320015","5":"#440B24","10":"#591836","20":"#6B1F42","30":"#8E335E","40":"#984068","50":"#B66087","60":"#C27899","70":"#D499B4","80":"#DCB2C5","90":"#E9CAD8","100":"#F6E4EB"},"flamingo":{"0":"#300005","5":"#53020F","10":"#6B0518","20":"#8E0B2A","30":"#B41541","40":"#D3305D","50":"#D94C75","60":"#DE678A","70":"#E68BA7","80":"#E6A7BA","90":"#EEC1CF","100":"#F7DCE4"},"rose":{"0":"#300000","5":"#520507","10":"#6C1114","20":"#8A1A1F","30":"#AF3036","40":"#C3434A","50":"#D9636B","60":"#D97E85","70":"#E69BA1","80":"#E6B2B6","90":"#EEC7CA","100":"#F7DCDE"},"horchata":{"0":"#2A1707","5":"#38200A","10":"#482A0F","20":"#543213","30":"#6B441E","40":"#795129","50":"#946A3E","60":"#A37D54","70":"#BA9B77","80":"#CAB49B","90":"#DBCBB9","100":"#EBE3D9"}}};
export const SLACK_THEME_GROUPS = [
 {
  "id": "single-color",
  "name": "단일 색상",
  "themes": [
   {
    "id": "aubergine",
    "name": "Aubergine",
    "brightness": 6,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "aubergine",
    "highlight1": "aubergine",
    "highlight2": "jade",
    "important": "aubergine"
   },
   {
    "id": "clementine",
    "name": "Clementine",
    "brightness": 4,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "tangerine",
    "highlight1": "tangerine",
    "highlight2": "jade",
    "important": "tangerine"
   },
   {
    "id": "banana",
    "name": "Banana",
    "brightness": 2,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "sunflower",
    "highlight1": "sunflower",
    "highlight2": "jade",
    "important": "sunflower"
   },
   {
    "id": "jade",
    "name": "Jade",
    "brightness": 4,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "jade",
    "highlight1": "jade",
    "highlight2": "jade",
    "important": "jade"
   },
   {
    "id": "lagoon",
    "name": "Lagoon",
    "brightness": 5,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "lagoon",
    "highlight1": "lagoon",
    "highlight2": "jade",
    "important": "lagoon"
   },
   {
    "id": "barbra",
    "name": "Barbra",
    "brightness": 3,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "flamingo",
    "highlight1": "flamingo",
    "highlight2": "jade",
    "important": "flamingo"
   },
   {
    "id": "gray",
    "name": "Gray",
    "brightness": 2,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "gray",
    "highlight1": "gray",
    "highlight2": "jade",
    "important": "flamingo"
   },
   {
    "id": "mood-indigo",
    "name": "Mood Indigo",
    "brightness": 6,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "indigo",
    "highlight1": "indigo",
    "highlight2": "jade",
    "important": "indigo"
   }
  ]
 },
 {
  "id": "vision-assistive",
  "name": "시력 보조 색상",
  "themes": [
   {
    "id": "tritanopia",
    "name": "Tritanopia",
    "brightness": 6,
    "sidebarInverted": true,
    "useCustomHex": true,
    "primary": "aubergine",
    "custom": {
     "primary": "#000000",
     "highlight1": "#F8F8F8",
     "highlight2": "#20A271",
     "important": "#EF3E75"
    },
    "highlight1": "jade",
    "highlight2": "jade",
    "important": "paprika"
   },
   {
    "id": "protanopia-and-deuteranopia",
    "name": "Protanopia & Deuteranopia",
    "brightness": 6,
    "sidebarInverted": true,
    "useCustomHex": true,
    "primary": "aubergine",
    "custom": {
     "primary": "#2D0033",
     "highlight1": "#F9EDFF",
     "highlight2": "#20A271",
     "important": "#EABDFB"
    },
    "highlight1": "grass",
    "highlight2": "grass",
    "important": "aubergine"
   }
  ]
 },
 {
  "id": "fun-and-new",
  "name": "재미있고 새로움",
  "themes": [
   {
    "id": "raspberry-beret",
    "name": "Raspberry Beret",
    "brightness": 3,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "aubergine",
    "highlight1": "flamingo",
    "highlight2": "aubergine",
    "important": "flamingo"
   },
   {
    "id": "big-business",
    "name": "Big Business",
    "brightness": 4,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "gray",
    "highlight1": "indigo",
    "highlight2": "indigo",
    "important": "indigo"
   },
   {
    "id": "pog",
    "name": "POG",
    "brightness": 3,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "sangria",
    "highlight1": "honeycomb",
    "highlight2": "sunflower",
    "important": "sunflower"
   },
   {
    "id": "mint-chip",
    "name": "Mint Chip",
    "brightness": 3,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "cilantro",
    "highlight1": "indigo",
    "highlight2": "indigo",
    "important": "horchata"
   },
   {
    "id": "pbj",
    "name": "PB&J",
    "brightness": 3,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "horchata",
    "highlight1": "sangria",
    "highlight2": "sangria",
    "important": "flamingo"
   },
   {
    "id": "chill-vibes",
    "name": "Chill Vibes",
    "brightness": 4,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "jade",
    "highlight1": "aquarium",
    "highlight2": "jade",
    "important": "aquarium"
   },
   {
    "id": "forest-floor",
    "name": "Forest Floor",
    "brightness": 4,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "grass",
    "highlight1": "horchata",
    "highlight2": "sunflower",
    "important": "sunflower"
   },
   {
    "id": "slackr",
    "name": "Slackr",
    "brightness": 3,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "flamingo",
    "highlight1": "lagoon",
    "highlight2": "mojito",
    "important": "flamingo"
   },
   {
    "id": "sea-glass",
    "name": "Sea Glass",
    "brightness": 3,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "aquarium",
    "highlight1": "aubergine",
    "highlight2": "aquarium",
    "important": "aubergine"
   },
   {
    "id": "lemon-lime",
    "name": "Lemon Lime",
    "brightness": 4,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "sunflower",
    "highlight1": "cilantro",
    "highlight2": "aubergine",
    "important": "cilantro"
   },
   {
    "id": "falling-leaves",
    "name": "Falling Leaves",
    "brightness": 4,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "horchata",
    "highlight1": "sunflower",
    "highlight2": "tangerine",
    "important": "tomato"
   },
   {
    "id": "sunrise",
    "name": "Sunrise",
    "brightness": 2,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "tangerine",
    "highlight1": "flamingo",
    "highlight2": "campfire",
    "important": "honeycomb"
   }
  ]
 },
 {
  "id": "updated-classics",
  "name": "업데이트된 클래식",
  "themes": [
   {
    "id": "choco-mint",
    "name": "Choco Mint",
    "brightness": 5,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "horchata",
    "highlight1": "jade",
    "highlight2": "gray",
    "important": "jade"
   },
   {
    "id": "cmyk",
    "name": "CMYK",
    "brightness": 3,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "lagoon",
    "highlight1": "flamingo",
    "highlight2": "sunflower",
    "important": "lagoon"
   },
   {
    "id": "haberdashery",
    "name": "Haberdashery",
    "brightness": 6,
    "sidebarInverted": true,
    "useCustomHex": false,
    "primary": "lagoon",
    "highlight1": "sunflower",
    "highlight2": "cilantro",
    "important": "rose"
   },
   {
    "id": "hoth",
    "name": "Hoth",
    "brightness": 1,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "gray",
    "highlight1": "lagoon",
    "highlight2": "cilantro",
    "important": "rose"
   },
   {
    "id": "ochin",
    "name": "Ochin",
    "brightness": 5,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "ocean",
    "highlight1": "ocean",
    "highlight2": "cilantro",
    "important": "mojito"
   },
   {
    "id": "sweet-treat",
    "name": "Sweet Treat",
    "brightness": 2,
    "sidebarInverted": false,
    "useCustomHex": false,
    "primary": "tomato",
    "highlight1": "tomato",
    "highlight2": "horchata",
    "important": "jade"
   }
  ]
 }
];
