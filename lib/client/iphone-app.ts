"use client";
import { useSyncExternalStore } from "react";

/** The site opened from the home screen of an iPhone: only there `standalone` is true. Safari, Android and computers never are. */
const isIphoneApp = () => (navigator as { standalone?: boolean }).standalone === true && /iPhone|iPod/.test(navigator.userAgent);
const never = () => () => {};

/** False on the server and at first paint, so that everybody gets the same page. */
export const useIphoneApp = () => useSyncExternalStore(never, isIphoneApp, () => false);
