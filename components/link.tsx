import NextLink from "next/link";
import type { ComponentProps } from "react";

/** Loads a page only when it is opened. Next would otherwise ask the server for every link on the screen: 62 requests for the home page. */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
