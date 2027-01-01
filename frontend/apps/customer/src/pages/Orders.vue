<script setup lang="ts">
import XPrice from '../components/base/XPrice.vue'
import XSkeleton from '../components/base/XSkeleton.vue'
import XEmpty from '../components/base/XEmpty.vue'
import XNavBar from '../components/base/XNavBar.vue'

import { ref, onUnmounted } from 'vue'
import { Receipt } from 'lucide-vue-next'
import { useShop } from '../store'
import { router } from '../router'
import { netQty, quote, type Order } from '@xiangkou/shared'
import { tr, clock, toast } from '../feedback'
const s = useShop(),
  loading = ref(true)
void s.pullOrders().finally(() => (loading.value = false))
const timer = setInterval(() => void s.pullOrders(), 60000)
onUnmounted(() => clearInterval(timer))
function reorder(order: Order) {
  if (!s.shop.open) { toast(tr('menu.cartClosed')); return }
  const skipped = new Set<string>()
  let added = 0
  for (const item of order.items) {
    const dish = s.dish(item.dishId)
    const line = quote(dish,item.specKey,1,item.remark)
    const wanted = netQty(item)
    if (!wanted) continue
    const room = (dish?.stock ?? 99) - s.qty(item.dishId)
    const qty = Math.min(room,wanted,(s.shop.maxItems ?? 99)-s.count)
    const change = line && qty > 0 ? s.modify(line,qty) : 0
    if (change !== wanted) skipped.add(item.name)
    added += change
  }
  sessionStorage.removeItem('parentNo')
  toast(skipped.size ? '已跳过售罄或超量部分：' + [...skipped].join('、') : added ? '已加入购物车' : '没有可加入的菜品',!!added)
  void router.replace(s.menuPath)
}
</script>
<template>
  <section class="page">
    <XNavBar :title="tr('orders.title')" :back="s.menuPath" />
    <XSkeleton v-if="loading" />
    <div v-else class="scroll px">
      <XEmpty
        v-if="!s.orders.length"
        :icon="Receipt"
        :title="tr('orders.empty')"
        :action="tr('orders.emptyBtn')"
        @action="router.replace(s.menuPath)"
      />
      <article v-for="o in s.orders" :key="o.orderNo" class="hair">
      <button class="block between"
        @click="router.push('/order/' + o.orderNo)"
      >
        <div>
          <h1 class="num">{{ o.pickupNo }}</h1>
          <small>{{ clock(o.createdAt) }}</small>
        </div>
        <div class="grow ellipsis">
          <div class="order-meta small muted">
            {{ o.dineType === 'takeaway' ? '打包' : o.table + ' 桌 · 堂食' }}
          </div>
          <div>
            {{
              tr('orders.summary', {
                first: o.items
                  .slice(0, 2)
                  .map((i) => i.name)
                  .join('、'),
                n: o.items.length,
              })
            }}
          </div>
        </div>
        <div class="tr">
          <XPrice :fen="o.totalFen" />
          <p class="small" :class="['done', 'cancelled'].includes(o.status) ? 'muted' : 'ok'">
            {{
              o.status === 'cancelled'
                ? tr('ui.cancelled')
                : o.status === 'done'
                  ? tr('orders.finished')
                  : o.status === 'ready'
                    ? '请取餐'
                    : o.status === 'cooking'
                      ? '制作中'
                      : tr('orders.ongoing')
            }}
          </p>
        </div>
      </button>
      <button class="again danger" @click="reorder(o)">再来一单</button>
      </article>
    </div>
  </section>
</template>
<style scoped>
button {
  min-height: 76px;
  gap: var(--sp-4);
}
.again { display:block; margin-left:auto; min-height:var(--hit); }
.grow {
  text-align: left;
}
</style>
