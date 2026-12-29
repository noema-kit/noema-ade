// Keeps what shows in a view where it is while what is above it changes
// height, and moves no view that is moving. No engine's own scroll anchor
// serves: a view set by `scrollTop` while a trackpad glides goes to where the
// page last knew it, behind the glide, which WebKit then lets go of. So a view
// kept by this has none (`overflow-anchor: none`): what scrolls in it, the
// column, is lifted by as much as what is above has grown, which leaves what
// shows and the view's scroll as they were. The view takes the lift once it
// rests, or at the top, where the lift would end the way up.

const REST = 150; // How long after the last scroll the view counts as at rest, in milliseconds.

/** The lift of `column` in the view `scroll`. */
export function liftOf(scroll: HTMLElement, column: HTMLElement) {
  let lifted = 0;
  let resting = 0; // The timer that ends once the view has rested.

  /** Stands the column `by` pixels above its place: what shows moves, and the view's scroll stays. */
  function stand(by: number) {
    lifted = by;
    column.style.marginTop = by ? `${-by}px` : "";
    scroll.classList.toggle("lifted", by >= 1);
  }

  /**
   * Has the view take the lift: it scrolls by as much, and the part of a pixel
   * it cannot scroll by stays lifted. A view at either end cannot take the
   * rest, which is let go of, so nothing in it stays out of reach.
   */
  function settle() {
    clearTimeout(resting);
    resting = 0;
    if (Math.abs(lifted) < 1 || !scroll.clientHeight) return;
    const before = column.getBoundingClientRect().top;
    const by = lifted;
    stand(0);
    scroll.scrollTo({ top: scroll.scrollTop + by });
    const left = column.getBoundingClientRect().top - before;
    const ended = scroll.scrollTop <= 0 || scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 1;
    stand(ended && Math.abs(left) >= 1 ? 0 : left);
  }

  return {
    /** How far the column stands above its place, which the view has yet to take, in pixels. */
    get by() {
      return lifted;
    },
    /** Lifts the column `by` pixels more, as what is above has grown by as much. */
    raise: (by: number) => stand(lifted + by),
    settle,
    /**
     * Has the view take the lift once it has been still for REST, counted again
     * when it has just `moved`; or at once at a top: the view's own, where a
     * column lifted would end the way up, or the column's, above which one
     * lowered would show nothing.
     */
    settleSoon(moved = false) {
      if (Math.min(scroll.scrollTop, scroll.scrollTop + lifted) <= 0) return settle();
      if (moved) {
        clearTimeout(resting);
        resting = 0;
      }
      if (Math.abs(lifted) >= 1) resting ||= window.setTimeout(settle, REST);
    },
  };
}
