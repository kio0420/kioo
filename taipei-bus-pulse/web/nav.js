// Section links of stats.html and analysis.html (test copy only): marks the link of the section
// being read with aria-current and keeps it in view in the horizontally scrolling link bar.
// Touches nothing else on the page.
const bar = document.querySelector("nav.sections");
const links = bar ? [...bar.querySelectorAll('a[href^="#"]')] : [];
const sections = links.map((a) => document.getElementById(a.getAttribute("href").slice(1))).filter(Boolean);

function mark(id) {
  for (const a of links) {
    const on = a.getAttribute("href") === `#${id}`;
    if (on) a.setAttribute("aria-current", "location");
    else a.removeAttribute("aria-current");
    if (on) {
      const box = a.parentElement;
      const left = a.offsetLeft - box.offsetLeft;
      if (left < box.scrollLeft || left + a.offsetWidth > box.scrollLeft + box.clientWidth) {
        box.scrollTo({ left: Math.max(0, left - 16), behavior: "smooth" });
      }
    }
  }
}

if (sections.length && "IntersectionObserver" in window) {
  const visible = new Set();
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target.id);
        else visible.delete(e.target.id);
      }
      const first = sections.find((s) => visible.has(s.id));
      if (first) mark(first.id);
    },
    // a section counts as "being read" while it crosses the band just under the sticky bar
    { rootMargin: "-110px 0px -60% 0px" },
  );
  for (const s of sections) io.observe(s);
}
for (const a of links) a.addEventListener("click", () => mark(a.getAttribute("href").slice(1)));
