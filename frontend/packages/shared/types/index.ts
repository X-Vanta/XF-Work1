export type Mode = 'standard' | 'elder'
export type DineType = 'dine_in' | 'takeaway'
export interface TableInfo {
  id: string
  enabled: boolean
}
export interface StoreSettings {
  name: string
  open: boolean
  openTime: string
  closeTime: string
  notice: string
  packFee: number
  baseMinutes: number
  minutesPerOrder: number
  warnMinutes: number
  urgentMinutes: number
  showAiDebug: boolean
  recommendationLimit?: number
  phone?: string
  address?: string
  periods?: {start:string;end:string}[]
  automatic?: boolean
  noticeVisible?: boolean
  maxItems?: number
  showPeople?: boolean
  cookMinutes?: number
  stoves?: number
  autoPrint?: 'manual'|'new'|'ready'
  voiceService?: string
  voiceRate?: number
  voiceName?: string
  shareTitle?: string
  shareText?: string
  shareImage?: string
}
export interface Category {
  id: number
  name: string
  sort: number
  visible: boolean
}
export interface DishSpec {
  name: string
  extraFen: number
  soldOut?: boolean
}
export interface DishSpecGroup {
  name: string
  required: boolean
  multiple?: boolean
  options: DishSpec[]
}
export interface Dish {
  id: number
  name: string
  categoryId: number
  category: string
  sort: number
  visible: boolean
  price: number
  specs: DishSpecGroup[]
  description: string
  elderDescription: string
  spicy: string
  soldOut: boolean
  allergens: string[]
  ingredients: string[]
  aliases: string[]
  unit: string
  tags: string[]
  soft: boolean
  image?: string
  thumbnail?: string
}
export interface Menu {
  categories: Category[]
  dishes: Dish[]
  settings: StoreSettings
  tables: TableInfo[]
  version: number
}
export interface CartItem {
  dishId: number
  name: string
  specKey: string
  qty: number
  price: number
  remark: string
  unit: string
  ai?: boolean
}
export type OrderStatus = 'submitted' | 'received' | 'cooking' | 'ready' | 'done' | 'cancelled'
export interface OrderRequest {
  table: string
  dineType: DineType
  items: CartItem[]
  packFee: number
  remark: string
  people?: number
  parentNo?: string
}
export interface Order extends OrderRequest {
  orderNo: string
  pickupNo: string
  idempotencyKey: string
  status: OrderStatus
  createdAt: number
  timeline: Partial<Record<OrderStatus, number>>
  totalFen: number
  aheadCount?: number
  estimatedMinutes?: number
}
export interface ConflictItem extends CartItem {
  oldPrice: number
  newPrice: number
}
export type Conflict = {
  status: 409
  code: 'SOLD_OUT' | 'PRICE_CHANGED'
  items: ConflictItem[]
  totalFen: number
  packFee: number
}
export type SubmitResult = { status: 201; order: Order } | Conflict | { status: 403; code: 'STORE_CLOSED' }
export interface WordRule {
  word: string
  category: 'limit' | 'health' | 'promise' | 'custom'
  suggestion: string
  builtin?: boolean
  disabled?: boolean
  replacement?: string
}
export interface Dictionary {
  rules: WordRule[]
  whitelist: string[]
}
export interface Card {
  dishId: number
  qty: number
  reason: string
  specKey?: string
  remark?: string
}
export interface CartPatch {
  op: 'add' | 'remove'
  dishId: number
  qty: number
  specKey?: string
  remark?: string
}
export interface ChatRequest {
  sessionId: string
  table: string
  dineType: DineType
  mode: Mode
  message: string
  cart: CartItem[]
}
export interface ToolCall {
  name: string
  args: Record<string, unknown>
  result: Record<string, unknown>
  latencyMs: number
}
export interface Usage {
  total_tokens: number
  prompt_tokens?: number
  completion_tokens?: number
}
export interface AiLogEntry {
  kind?: "chat"|"description"|"voice"
  filterMs?:number
  messageId: string
  at: number
  model: string
  request: ChatRequest
  tools: ToolCall[]
  response: { text: string; items: Card[]; patch: CartPatch[]; quickReplies: string[]; checkout: boolean }
  filtered: string[]
  latencyMs: number
  usage: Usage
  status: 'ok' | 'aborted' | 'error'
}
export type StreamEvent =
  | { event: 'tool'; data: { id: string; name: string; label: string; state: 'running' | 'done' } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'cards'; data: { items: Card[]; title: string } }
  | { event: 'cart'; data: { patch: CartPatch[]; reason: 'user_confirmed' | 'go_checkout' } }
  | { event: 'quick_replies'; data: { items: string[] } }
  | {
      event: 'done'
      data: { messageId: string; usage: Usage; latencyMs: number; tools?: ToolCall[]; model?: string }
    }
  | { event: 'error'; data: { code: string; message: string } }
export interface Queue {
  orderNo?: string
  ahead: number
  etaMin: number
}
export interface SocketPayloads {
  'menu:dish_updated': Pick<Dish, 'id' | 'price' | 'soldOut' | 'name'> & Partial<Dish>
  'menu:reload': { version?: number }
  'store:status': Pick<StoreSettings, 'open' | 'notice'> & Partial<StoreSettings>
  'order:new': Order
  'order:ack': { orderNo: string; at: number }
  'order:status': { orderNo: string; status: OrderStatus; at: number }
  'order:updated': Partial<Order> & { orderNo: string; status: OrderStatus }
  'queue:updated': Queue
  'ai:log': AiLogEntry
  'words:updated': Dictionary
  'kds:pin': {revision:number}
  'staff:call': { table: string; orderNo?: string; at: number }
  connection: { online: boolean }
}
export type SocketEvent = keyof SocketPayloads
export type Envelope = { [K in SocketEvent]: { event: K; data: SocketPayloads[K] } }[SocketEvent]
