<template>
  <span class="dots center"><i /><i /><i /></span>
</template>
<style scoped>
.dots {
  display: inline-flex;
  gap: 6px;
  vertical-align: middle;
}
.dots i {
  width: 6px;
  height: 6px;
  background: currentColor;
  border-radius: 50%;
  animation: blink 0.96s infinite alternate;
}
i + i {
  animation-delay: 160ms;
}
i + i + i {
  animation-delay: 320ms;
}
@keyframes blink {
  from {
    opacity: 0.2;
  }
  to {
    opacity: 1;
  }
}
</style>
