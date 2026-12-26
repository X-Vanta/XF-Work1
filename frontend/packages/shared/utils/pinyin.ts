const groups: Record<string, string> = {
  a: '安澳奥艾',
  b: '保拌饼白包冰菠爆煲堡卜薄饱棒扁八北百',
  c: '炒菜葱茶醋脆餐橙肠翅串错川纯草常赤春',
  d: '蛋豆丁大炖刀冬带肚东打剁豆冻淡地',
  e: '耳鹅',
  f: '番饭腐粉肥蜂风凤法发佛',
  g: '盖宫羹瓜骨干锅果菇甘糕糕干鸽桂格',
  h: '红黄花黑海火烩喝糊虎胡盒滑烘蚝',
  j: '鸡椒煎饺浆酱金菌姜筋卷酒尖桔家加韭夹',
  k: '口可烤扣咖块',
  l: '拉凉卤辣龙里萝绿馏梨柳莲栗芦蓝烙冷',
  m: '面麻木梅米檬蘑蜜猫馒闷焖莓毛麦末',
  n: '牛柠奶南嫩泥浓糯',
  p: '婆拍排皮品片苹果泡盘',
  q: '茄青清芹汽荞切球巧全',
  r: '肉热软乳日',
  s: '酸丝烧三食水生蒜松素笋山手少沙蔬薯什寿上爽',
  t: '汤糖土甜腿条桃铁头团桃台天艇',
  w: '味温碗丸五乌无王瓦',
  x: '小西香虾鲜馅咸血雪熏蟹新秀杏熙',
  y: '油鱼玉饮羊鸭盐圆椰叶烟意洋燕腰药芋野',
  z: '炸蒸粥猪汁竹粽仔杂芝子掌煮招汁枣紫总',
}
const initials = new Map(
  Object.entries(groups).flatMap(([key, chars]) => Array.from(chars, (c) => [c, key] as const)),
)
export const pinyin = (s: string) => Array.from(s, (c) => initials.get(c) ?? c.toLowerCase()).join('')
export function matches(d: { name: string; aliases: string[] }, q: string) {
  const key = q.trim().toLowerCase().replace(/\s+/g, '')
  return [d.name, ...d.aliases].some((s) => s.toLowerCase().includes(key) || pinyin(s).includes(key))
}
