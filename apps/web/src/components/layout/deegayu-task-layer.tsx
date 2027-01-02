'use client';

import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import { createPortal } from 'react-dom';

const PHONE = '(max-width: 639px), (max-width: 950px) and (max-height: 500px) and (pointer: coarse)';

/** Escape transformed dashboard wrappers on touch screens without changing the desktop tree. */
export function DeegayuTaskLayer(props: ComponentPropsWithoutRef<'div'>) {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return phone ? createPortal(<div {...props} />, document.body) : <div {...props} />;
}
