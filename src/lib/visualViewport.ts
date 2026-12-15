// 키보드가 올라오면 보이는 영역(visual viewport)이 줄어든다. 화면을 그 크기·위치에 맞추려고 "위|높이"를 읽는다.
// (iOS Safari는 입력창이 가려지면 보이는 영역을 위로 밀어 올리므로 위치(offsetTop)도 함께 따라간다.)
export function subscribeVisualViewport(cb: () => void) {
  const v = window.visualViewport;
  v?.addEventListener("resize", cb);
  v?.addEventListener("scroll", cb);
  window.addEventListener("resize", cb);
  return () => {
    v?.removeEventListener("resize", cb);
    v?.removeEventListener("scroll", cb);
    window.removeEventListener("resize", cb);
  };
}

export const readVisualViewport = () => {
  const v = window.visualViewport;
  return v ? `${Math.round(v.offsetTop)}|${Math.round(v.height)}` : "";
};

// 편집·게시 화면이 떠 있는 동안 뒤의 페이지가 스크롤되며 화면이 튀지 않게 잠근다. 여러 화면이 겹쳐 잠가도 마지막 하나가 풀릴 때 풀린다.
let scrollLocks = 0;
export function lockPageScroll(): () => void {
  const html = document.documentElement;
  scrollLocks++;
  html.style.overflow = "hidden";
  return () => {
    scrollLocks--;
    if (scrollLocks === 0) html.style.overflow = "";
  };
}
