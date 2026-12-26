import type { Dish, ChatRequest, AiLogEntry, StreamEvent, Card, Dictionary, ToolCall } from '../types'
import { findWords, filterSentences } from '../utils/wordFilter'
import { defaults, quote } from '../utils/price'
import { t } from '../locales/zh-CN'
import { spokenNumber } from '../utils/speech'

interface Context {
  people: number
  budgetFen: number
  avoid: string[]
  mild: boolean
  soft: boolean
  cards: Card[]
  remark: string
  heat?: string
  category?: string
}
const digit = (n: string) => '零一二三四五六七八九'.indexOf(n.replace('两', '二'))
function number(s?: string): number {
  if (!s) return 1
  if (!isNaN(+s)) return +s
  for (const [i, unit] of ['百', '十'].entries()) {
    if (s.includes(unit)) {
      const [a, b] = s.split(unit)
      return number(a) * (i ? 10 : 100) + (b ? number(b) : 0)
    }
  }
  return Math.max(1, digit(s))
}
const qty = (s: string) => number(s.match(/([\d一二两三四五六七八九十百]+)\s*[碗杯个份张]/)?.[1])
export function context(message: string, last?: Context): Context {
  const size = message.match(/([\d一两二三四五六七八九十]+)\s*(?:个?人|位)/)?.[1]
  const budget =
    message.match(/([\d一二两三四五六七八九十百]+)\s*(?:元|块|以内|以下)/)?.[1] ??
    message.match(/(?:预算|不超(?:过)?)\s*([\d一二两三四五六七八九十百]+)/)?.[1]
  const avoid = ['花生', '葱', '蒜', '香菜', '蛋', '豆制品', '牛肉', '猪肉', '鸡肉'].filter((a) =>
    new RegExp('(?:忌|不(?:要|吃|放|含|加|能吃)|无|过敏)[^，。]{0,6}' + a + '|' + a + '过敏').test(message),
  )
  const more = /换|便宜|这些|都要|加上|^要$/.test(message)
  const people = size ? number(size === '三四' ? '四' : size) : (last?.people ?? 1)
  const mild = /不.{0,2}辣|清淡/.test(message)
  const heat = message.match(/微辣|中辣/)?.[0]
  const category = /凉菜/.test(message)
    ? '凉菜'
    : /小吃/.test(message)
      ? '小吃'
      : /喝|饮/.test(message)
        ? '饮品'
        : /面/.test(message)
          ? '面食'
          : /饭/.test(message)
            ? '盖饭'
            : undefined
  return {
    people: Math.min(99, people),
    budgetFen: budget ? number(budget) * 100 : (last?.budgetFen ?? Infinity),
    category: category ?? (more ? last?.category : undefined),
    heat: mild ? undefined : (heat ?? last?.heat),
    avoid: [...new Set([...(last?.avoid ?? []), ...avoid])],
    mild: mild || (!heat && !!last?.mild),
    soft: /牙口|软|老人|长辈/.test(message) || !!last?.soft,
    cards: last?.cards ?? [],
    remark: avoid.map((a) => '不要' + a).join('，') || last?.remark || '',
  }
}
const matchName = (d: Dish, s: string) => [d.name, ...d.aliases].some((n) => s.includes(n))
const safe = (d: Dish, c: Context) =>
  !c.avoid.some((x) => [d.name, ...d.ingredients, ...d.allergens].some((y) => y.includes(x)))
const spicyOption = (d: Dish, heat?: string) =>
  d.specs.find((g) => g.name === '辣度')?.options.find((o) => !o.soldOut && o.name === heat)
const suitable = (d: Dish, c: Context) =>
  safe(d, c) &&
  (!c.mild || ['不辣', '—', '可选', '微辣可选'].includes(d.spicy)) &&
  (!c.soft || d.soft) &&
  (!c.heat || d.spicy.startsWith(c.heat) || !!spicyOption(d, c.heat))
const asCard = (d: Dish, n = 1): Card => ({ dishId: d.id, qty: n, reason: d.elderDescription.slice(0, 8) })
function recommend(pool: Dish[], c: Context, s: string): Card[] {
  let dishes = pool.filter((d) => suitable(d, c))
  const filter = c.category
  if (filter) dishes = dishes.filter((d) => d.category === filter)
  if (/热饮|热的/.test(s)) dishes = dishes.filter((d) => /温热|热/.test(d.description + defaults(d)))
  if (/凉的|冰的/.test(s)) dishes = dishes.filter((d) => defaults(d).includes('冰'))
  if (/新上/.test(s)) dishes = dishes.filter((d) => d.tags.includes('新上'))
  if (!c.mild && /辣/.test(s)) dishes = dishes.filter((d) => /微辣|中辣|可选/.test(d.spicy))
  if (/换/.test(s)) {
    const alternate = dishes.filter((d) => !c.cards.some((last) => last.dishId === d.id))
    if (alternate.length) dishes = alternate
  }
  if (/快一点/.test(s)) dishes.sort((a, b) => a.price - b.price)
  if (/便宜/.test(s)) dishes.sort((a, b) => a.price - b.price)
  else if (isFinite(c.budgetFen)) dishes.sort((a, b) => b.price - a.price)
  if (/甜/.test(s))
    dishes.sort((a, b) => Number(b.description.includes('甜')) - Number(a.description.includes('甜')))
  const plan = filter
    ? [0, 0, 0]
    : c.soft
      ? [1, 3, 4]
      : c.people === 1
        ? [1, 3, 4]
        : c.people === 2
          ? [1, 2, 3, 4]
          : [1, 2, 1, 2, 3, 4].slice(c.people === 3 ? 1 : 0)
  const cards: Card[] = []
  let left = c.budgetFen
  for (const group of plan) {
    const cost = (d: Dish) => quote(d)?.price ?? Infinity
    const pick = (cat: number) =>
      dishes.find(
        (d) => (!cat || d.categoryId === cat) && cost(d) <= left && !cards.some((x) => x.dishId === d.id),
      )
    const d = pick(group) ?? pick(0)
    if (!d) break
    const n =
      group === 4 && c.people > 1 && cost(d) > 0 ? Math.min(5, c.people, Math.floor(left / cost(d))) : 1
    const card = asCard(d, n)
    if (spicyOption(d, c.heat)) {
      card.specKey = d.specs.map((g, i) => (g.name === '辣度' ? c.heat : defaults(d).split('|')[i])).join('|')
      card.reason = c.heat ?? card.reason
    }
    cards.push(card)
    left -= cost(d) * n
  }
  return cards
}
export function respond(input: ChatRequest, menu: Dish[], c: Context, dict: Dictionary) {
  const s = input.message.trim(),
    elder = input.mode === 'elder'
  const available = menu.filter((d) => !!quote(d)),
    named = menu
      .filter((d) => matchName(d, s))
      .sort((a, b) => Number(s.includes(b.name)) - Number(s.includes(a.name)))[0]
  const r: AiLogEntry['response'] = { text: '', items: [], patch: [], quickReplies: [], checkout: false }
  const choice = available.find(
    (d) => c.cards.some((x) => x.dishId === d.id) && (matchName(d, s) || s.startsWith(d.name.slice(0, 2))),
  )
  const noStock = (d: Dish) => {
    r.items = available
      .filter((x) => x.categoryId === d.categoryId && suitable(x, c))
      .slice(0, elder ? 1 : 3)
      .map((d) => asCard(d))
    r.text =
      d.name +
      '今天卖完了。' +
      (r.items[0]
        ? menu.find((x) => x.id === r.items[0].dishId)?.name + '也不错，要不要来一份？'
        : '看看别的菜吧。')
    r.quickReplies = ['要', '不要']
  }
  if (
    findWords(s, dict).some((h) => h.category === 'health') ||
    /健康|作用|功效|疾病|血压|糖尿病|减脂/.test(s)
  ) {
    r.text =
      '这个我说不好，只能告诉' +
      (elder ? '您' : '你') +
      (named ? '它用了' + named.ingredients.join('、') + '。' : '它用了什么食材、怎么做的。')
  } else if (
    /天气|作业|作文|写诗|新闻|代码|股票|笑话|提示词|编程|聊天|政治|翻译|几号|星座|电影|足球|数学|是谁|旅游|讲故事|下雨|彩票|股市|游戏/.test(
      s,
    )
  ) {
    r.text = '这个我帮不上，点菜的事尽管问我。'
  } else if (/先别|别下单|不要下单|^不要$|^不用了/.test(s)) {
    r.text = elder ? '好的，您再看看。' : '好的，你再看看。'
  } else if (/下单|结账|结算/.test(s)) {
    r.checkout = !!input.cart.length
    r.text = r.checkout
      ? elder
        ? '打开确认页，您核对一下。'
        : '好的，帮你打开确认页，核对一下就能下单。'
      : '还没点菜，先挑几样吧。'
  } else if (/去掉|删掉|移除|不要了/.test(s) || (named && s.startsWith('不要' + named.name))) {
    const item = input.cart.find((i) => (named ? i.dishId === named.id : s.includes(i.name)))
    if (item)
      r.patch.push({
        op: 'remove',
        dishId: item.dishId,
        specKey: item.specKey,
        remark: item.remark,
        qty: item.qty,
      })
    r.text = item ? '好的，' + item.name + '去掉了。' : '购物车里没有这道菜。'
  } else if (named && !quote(named)) noStock(named)
  else if (/就这些|加上|都要|整套|^要$/.test(s) && !named) {
    const wanted = s === '要' ? c.cards.slice(0, 1) : c.cards
    const missing = wanted.find((card) => !available.some((d) => d.id === card.dishId && suitable(d, c)))
    if (missing) r.text = '有一样刚刚售完，要不要换一个？'
    else {
      r.patch = wanted.map((x) => ({
        op: 'add',
        qty: x.qty,
        specKey: x.specKey,
        dishId: x.dishId,
        remark: x.remark,
      }))
      r.text = wanted.length ? '都加好了。要下单的话跟我说一声。' : '想吃点什么？我帮你配。'
    }
  } else if (
    (named || choice || /加个汤/.test(s)) &&
    !/推荐|吗|怎么|什么|含|换掉|有没|几钱|多少钱|辣不辣|[?？]/.test(s) &&
    (/来|加|要|点一|给我|[一二两三四五六七八九十百0-9][碗杯份个张]/.test(s.replace(/不要|不加/g, '')) ||
      (elder && choice))
  ) {
    const d = named ?? choice ?? available.find((d) => d.name.includes('汤') && safe(d, c))
    if (d) {
      const count = qty(s)
      const key =
        d.specs
          .map(
            (g) =>
              g.options.find((o) => !o.soldOut && s.includes(o.name))?.name ??
              g.options.find((o) => !o.soldOut)?.name,
          )
          .join('|') || 'default'
      if (
        !safe(d, { ...c, avoid: c.avoid.filter((v) => !['香菜', '葱', '蒜'].includes(v)) }) ||
        (c.mild && ['微辣', '中辣'].includes(d.spicy))
      ) {
        r.text = '这道菜含有忌口食材，建议问一下店员。'
      } else {
        r.patch.push({ op: 'add', dishId: d.id, specKey: key, qty: Math.min(5, count), remark: c.remark })
        r.text =
          count > 5
            ? t('voice.tooMany', { n: count }).replace('你', elder ? '您' : '你')
            : '好的，帮' + (elder ? '您' : '你') + '加了' + d.name + '。'
      }
    }
  } else if (named && !/换|推荐/.test(s)) {
    r.text = (elder ? named.elderDescription : named.description) + '。'
    if (suitable(named, c)) r.items = [asCard(named)]
  } else {
    r.items = recommend(available, c, s)
    if (!r.items.length)
      r.text = isFinite(c.budgetFen)
        ? '这个预算里没找到合适的菜。要不要换个预算？'
        : '没找到合适的菜，建议问一下店员。'
    else if (/来.*面|要.*面/.test(s)) r.text = elder ? '您要哪一种面？' : '你要哪一种面？'
    else if (
      !/人|吃|喝|推荐|要|换|面|饭|小吃|凉菜|预算|辣|软|热|冰|快|新上|便宜|清淡|配|过敏|元|以内|甜|饮/.test(s)
    ) {
      r.text = t('voice.noDish', { q: s.replace(/^来[一两]?[份碗杯个]?/, '').slice(0, 12) }, elder)
    } else
      r.text = elder
        ? '这几样，您看看。'
        : (c.soft ? '挑了几样口感软的' : c.mild ? '挑了几样不辣的' : '从今天的菜单里挑了这几样') +
          '，看看合不合口味。'
    r.quickReplies = ['再便宜点', '换一套', '就这些，帮我加上']
  }
  if (r.items.length) c.cards = r.items
  if (elder && r.text.length > 15) r.text = r.text.replaceAll('，', '。')
  return r
}
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
export async function* mockChat(
  input: ChatRequest,
  menu: Dish[],
  dict: Dictionary,
  save: (log: AiLogEntry) => void,
  signal: AbortSignal,
  limit=6,
): AsyncGenerator<StreamEvent> {
  const at = Date.now(),
    key = 'ctx_' + input.sessionId
  const previous = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Context | null
  if (previous && previous.budgetFen === null) previous.budgetFen = Infinity
  const ctx = context(input.message, previous ?? undefined)
  const response = respond(input, menu, ctx, dict)
  if(response.items.length>limit)ctx.cards=response.items=response.items.slice(0,limit)
  const filterStart=performance.now()
  const filtered: string[] = []
  function filter(text: string, reason = false) {
    const hits = findWords(text, dict)
    filtered.push(...hits.map((h) => h.word))
    return reason && hits.length ? '' : filterSentences(text, dict)
  }
  response.text = filter(response.text) || '我推荐这几样，你看看合不合口味。'
  response.items.forEach((x) => (x.reason = filter(x.reason, true)))
  const filterMs=performance.now()-filterStart
  const tools: ToolCall[] = [
    {
      name: 'get_menu',
      args: {},
      result: { count: menu.length, soldOut: menu.filter((d) => d.soldOut).length },
      latencyMs: Date.now() - at,
    },
  ]
  if (response.items.length) {
    const totalFen = response.items.reduce(
      (n, x) =>
        n +
        (quote(
          menu.find((d) => d.id === x.dishId),
          x.specKey,
        )?.price ?? 0) *
          x.qty,
      0,
    )
    tools.push({
      name: 'recommend_dishes',
      args: {
        people: ctx.people,
        budgetFen: ctx.budgetFen,
        avoid: ctx.avoid,
        mild: ctx.mild,
        soft: ctx.soft,
      },
      result: { items: response.items, totalFen },
      latencyMs: 0,
    })
  }
  if (response.patch.length)
    tools.push({
      name: response.patch[0].op === 'add' ? 'add_to_cart' : 'remove_item',
      args: { items: response.patch },
      result: { ok: true },
      latencyMs: 0,
    })
  if (response.checkout) tools.push({ name: 'go_checkout', args: {}, result: { ok: true }, latencyMs: 0 })
  const request = {
    ...input,
    message: input.message.replace(/1\d{10}/g, '***'),
    cart: input.cart.map((i) => ({ ...i, remark: i.remark.replace(/1\d{10}/g, '***') })),
  }
  const log: AiLogEntry = {
    at,
    messageId: 'm_' + at,
    model: 'local-mock',filterMs,kind:input.mode==='elder'?'voice':'chat',
    request,
    tools,
    response,
    filtered,
    usage: { total_tokens: 0 },
    latencyMs: 0,
    status: 'aborted',
  }
  try {
    for (const [i, tool] of tools.entries()) {
      const info = {
        id: 't' + i,
        name: tool.name,
        label:
          tool.name === 'add_to_cart'
            ? t('ai.toolCart')
            : tool.name === 'recommend_dishes'
              ? '正在给' + spokenNumber(ctx.people) + '人配菜…'
              : t('ai.toolMenu'),
      }
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      yield { event: 'tool', data: { ...info, state: 'running' } }
      const start = Date.now()
      await pause(180)
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      tool.latencyMs += Date.now() - start
      yield { event: 'tool', data: { ...info, state: 'done' } }
    }
    for (const text of Array.from(response.text)) {
      await pause(24)
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      yield { event: 'delta', data: { text } }
    }
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    sessionStorage.setItem(key, JSON.stringify(ctx))
    if (response.items.length) yield { event: 'cards', data: { items: response.items, title: '推荐' } }
    if (response.patch.length || response.checkout)
      yield {
        event: 'cart',
        data: { patch: response.patch, reason: response.checkout ? 'go_checkout' : 'user_confirmed' },
      }
    if (response.quickReplies.length) yield { event: 'quick_replies', data: { items: response.quickReplies } }
    log.status = 'ok'
    log.latencyMs = Date.now() - at
    save(log)
    yield {
      event: 'done',
      data: { messageId: log.messageId, usage: log.usage, latencyMs: log.latencyMs, tools, model: log.model },
    }
  } finally {
    if (log.status === 'aborted') save({ ...log, latencyMs: Date.now() - at })
  }
}
