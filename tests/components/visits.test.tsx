// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Visits } from "@/components/visits";

const track = vi.fn();
let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  track.mockReset();
  hidden = false;
  window.umami = { track };
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => { vi.useRealTimers(); delete window.umami; });
const minutes = (n: number) => void vi.advanceTimersByTime(n * 60_000);

it("signals after a minute and then every five, only while the page is in front", () => {
  const { unmount } = render(<Visits id="x" />);
  minutes(1);
  expect(track).toHaveBeenCalledTimes(1);
  minutes(9);
  expect(track).toHaveBeenCalledTimes(3);
  hidden = true;
  minutes(30);
  expect(track).toHaveBeenCalledTimes(3);
  hidden = false;
  minutes(5);
  expect(track).toHaveBeenCalledTimes(4);
  unmount();
  minutes(30);
  expect(track).toHaveBeenCalledTimes(4);
});
it("stops when nobody touches the page for very long, and goes on when somebody does", () => {
  render(<Visits id="x" />);
  minutes(300);
  expect(track).toHaveBeenCalledTimes(19);
  fireEvent.keyDown(window);
  minutes(5);
  expect(track).toHaveBeenCalledTimes(20);
});
it("does nothing when the script was blocked", () => {
  delete window.umami;
  render(<Visits id="x" />);
  expect(() => minutes(10)).not.toThrow();
});
