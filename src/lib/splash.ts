// 시작 화면(splash)을 언제 걷을지 정하는 신호. 걷는 시점은 첫 화면이 실제로 쓸 수 있게 되었을 때이고, 거기에 최소 표시 시간(SplashController)이 더해진다.
// 홈은 목록(과 첫 사진)을 다 받은 뒤 markScreenReady()를 부른다. 로그인 화면처럼 따로 불러올 것이 없는 화면은 로그인 상태만 정해지면 된다.
let screenReady = false;
let done = false; // 시작 화면이 이미 걷혔는지(이후 화면 이동에서는 기다리지 않는다)
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const markScreenReady = () => {
  if (screenReady) return;
  screenReady = true;
  emit();
};
export const markSplashDone = () => {
  done = true;
};
export const isSplashActive = () => !done;
export const subscribeScreenReady = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
export const getScreenReady = () => screenReady;
