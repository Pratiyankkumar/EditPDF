/**
 * The attributes that give a control a tip: its name, and when there is more
 * to say, a line under it. The name is for the eye only, since a control
 * already has a name that is read out; the line under it is read out too.
 */
export function tip(title: string, more?: string) {
  return more ? { 'data-tip': title, 'data-tip-more': more, 'aria-description': more } : { 'data-tip': title };
}
