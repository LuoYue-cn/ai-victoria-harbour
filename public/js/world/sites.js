// 手工建模的地标：位置（米坐标）、清除半径（移除同一位置的 OSM 轮廓）、介绍
// label:false 的条目不显示标签

export const LANDMARK_SITES = [
  { id: 'ifc2', name: '國際金融中心二期', en: 'Two IFC', x: -846, z: 969, h: 415, clear: 46, info: '2003 年落成，高 415.8 米。圆角收分塔身与皇冠状顶冠，是中环天际线的最高点。' },
  { id: 'ifc1', name: '國際金融中心一期', en: 'One IFC', x: -1086, z: 990, h: 210, clear: 36, info: '1998 年落成，高 210 米，与二期以裙楼商场相连。' },
  { id: 'boc', name: '中銀大廈', en: 'Bank of China Tower', x: -611, z: 1632, h: 367, clear: 40, info: '贝聿铭设计，1990 年落成。四组三角柱依次拔高，取「节节高升」之意，连天线高 367 米。' },
  { id: 'hsbc', name: '滙豐總行大廈', en: 'HSBC Main Building', x: -821, z: 1518, h: 179, clear: 40, info: '诺曼·福斯特设计，1985 年落成。外露钢桁架悬挂整座楼层，地面层架空让行人穿越。' },
  { id: 'ckc', name: '長江集團中心', en: 'Cheung Kong Center', x: -715, z: 1603, h: 283, clear: 34, info: '1999 年落成，高 283 米，方正的玻璃幕墙塔楼。' },
  { id: 'center', name: '中環中心', en: 'The Center', x: -1313, z: 1040, h: 346, clear: 42, info: '高 346 米，星形平面，入夜后灯带以彩虹色流转。' },
  { id: 'plaza', name: '中環廣場', en: 'Central Plaza', x: 634, z: 1552, h: 374, clear: 42, info: '1992 年落成，三角形平面，金银色幕墙；塔尖灯光按时刻变换颜色，是一座「灯光时钟」。' },
  { id: 'jardine', name: '怡和大廈', en: 'Jardine House', x: -860, z: 1224, h: 178, clear: 34, info: '1973 年落成，以一千七百多个圆窗闻名。' },
  { id: 'lippo1', name: '力寶中心', en: 'Lippo Centre', x: -431, z: 1615, h: 186, clear: 24, info: '双塔外挂凸出的玻璃体块，俗称「树熊大厦」。' },
  { id: 'lippo2', name: '力寶中心二座', en: 'Lippo Centre II', x: -391, z: 1648, h: 172, clear: 24, label: false },
  { id: 'hopewell', name: '合和中心', en: 'Hopewell Centre', x: 422, z: 2150, h: 216, clear: 32, info: '1980 年落成的圆柱形塔楼，曾是香港最高建筑。' },
  { id: 'hkcec', name: '香港會議展覽中心', en: 'HKCEC', x: 585, z: 1150, h: 65, clear: 120, info: '1997 年启用的新翼伸入海中，层叠翼形屋顶如海鸟展翅。' },
  { id: 'bauhinia', name: '金紫荊廣場', en: 'Golden Bauhinia', x: 690, z: 1068, h: 6, clear: 26, info: '回归纪念雕塑「永远盛开的紫荆花」。' },
  { id: 'tamar', name: '政府總部', en: 'Central Government', x: -222, z: 1490, h: 130, clear: 78, info: '2011 年启用，中空的「门常开」造型。' },
  { id: 'pla', name: '中環軍營大廈', en: 'PLA HK Building', x: -343, z: 1368, h: 113, clear: 28, label: false },
  { id: 'wheel', name: '香港摩天輪', en: 'Observation Wheel', x: -590, z: 962, h: 60, clear: 24, info: '中环海滨的 60 米高摩天轮。' },
  { id: 'peak', name: '凌霄閣', en: 'The Peak Tower', x: -1804, z: 2522, h: 45, clear: 42, info: '太平山顶的弧形观景台，俯瞰维港的经典角度。' },

  { id: 'icc', name: '環球貿易廣場', en: 'ICC', x: -749, z: -1039, h: 484, clear: 52, info: '2010 年落成，高 484 米，香港第一高楼，与对岸 IFC 组成「维港门廊」。' },
  { id: 'clock', name: '尖沙咀鐘樓', en: 'Clock Tower', x: 210, z: 45, h: 44, clear: 10, info: '1915 年落成的前九广铁路钟楼，红砖花岗岩，高 44 米。' },
  { id: 'cultural', name: '香港文化中心', en: 'Cultural Centre', x: 280, z: 32, h: 52, clear: 58, info: '1989 年启用，两翼飞檐般的弧形屋顶。' },
  { id: 'space', name: '香港太空館', en: 'Space Museum', x: 388, z: 2, h: 30, clear: 40, info: '蛋形穹顶的天象厅，1980 年启用。' },
  { id: 'peninsula', name: '半島酒店', en: 'The Peninsula', x: 440, z: -140, h: 115, clear: 46, info: '1928 年开业，「远东贵妇」；后方塔楼于 1994 年加建。' },
  { id: 'rosewood', name: '瑰麗酒店', en: 'Rosewood · Victoria Dockside', x: 852, z: -102, h: 270, clear: 42, info: '尖沙咀海滨的最高塔楼。' },
  { id: 'stars', name: '星光大道', en: 'Avenue of Stars', x: 790, z: 22, h: 4, clear: 0, info: '纪念香港电影的海滨长廊，李小龙铜像面向维港。' },
  { id: 'mplus', name: 'M+ 博物館', en: 'M+', x: -860, z: -757, h: 90, clear: 72, info: '2021 年开幕，塔楼立面是一块面向维港的巨型 LED 屏幕。' },
  { id: 'palace', name: '香港故宮文化博物館', en: 'Palace Museum', x: -1235, z: -848, h: 40, clear: 105, info: '2022 年开放，上宽下窄的古铜金色建筑。' },
  { id: 'xiqu', name: '戲曲中心', en: 'Xiqu Centre', x: -29, z: -908, h: 36, clear: 48, info: '灯笼造型的戏曲表演场地。' },
  { id: 'wkstation', name: '香港西九龍站', en: 'West Kowloon Station', x: -300, z: -1120, h: 30, clear: 100, info: '高铁总站，起伏的屋顶可步行观景。' },
  { id: 'coliseum', name: '香港體育館（紅館）', en: 'HK Coliseum', x: 1491, z: -808, h: 40, clear: 75, info: '倒金字塔造型，无数演唱会的舞台。' },
  { id: 'tstpier', name: '尖沙咀天星碼頭', en: 'Star Ferry · TST', x: 100, z: 55, h: 12, clear: 0, info: '天星小轮自 1888 年起往返维港两岸。走近码头按 E 登船。' },
  { id: 'cenpier', name: '中環天星碼頭', en: 'Star Ferry · Central', x: -652, z: 772, h: 28, clear: 0, info: '爱德华时代风格的中环七号码头。' },
];

export const SITE = Object.fromEntries(LANDMARK_SITES.map((s) => [s.id, s]));
