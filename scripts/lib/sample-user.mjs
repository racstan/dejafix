// Preloaded (node --import) into every process of the media's sample world, so fixes a person adds there
// are found by "person:Sam" and no real account name shows up in a screenshot.
import os from "node:os";
import { syncBuiltinESMExports } from "node:module";

const real = os.userInfo;
os.userInfo = (options) => ({ ...real(options), username: "Sam", homedir: "/home/sam" });
syncBuiltinESMExports();
