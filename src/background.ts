import { boot } from "./core/boot";
import { features } from "./core/features";

// No await above this line: listeners must be added while the script first runs.
boot(features);
