// DOM assertions used during browser QA inside the 390×844 iframe.
// Call with the iframe's document from an authorised browser QA runtime.
export function checkMobile(document) {
  const width = document.documentElement.clientWidth;
  const nav = document.querySelector('.mobile-nav');
  const buttons = [...document.querySelectorAll('.mobile-nav button')];
  if (width !== 390) throw new Error('Expected a 390-pixel test viewport');
  if (document.documentElement.scrollWidth > width) throw new Error('Horizontal overflow');
  if (!nav || getComputedStyle(nav).display !== 'flex') throw new Error('Mobile navigation missing');
  if (buttons.length !== 5) throw new Error('Expected five working navigation destinations');
  if (buttons.some(button => button.getBoundingClientRect().height < 44)) {
    throw new Error('Touch target below 44px');
  }
  return {passed: true, width, navigationButtons: buttons.length};
}
