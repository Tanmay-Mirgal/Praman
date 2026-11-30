import React from "react";
import { Composition, registerRoot, staticFile } from "remotion";
import { PramanPitch, type Manifest } from "./Composition";
import { H, W } from "./theme";

const Root: React.FC = () => (
  <Composition
    id="PramanPitch"
    component={PramanPitch}
    width={W}
    height={H}
    fps={30}
    durationInFrames={30 * 60}
    defaultProps={{ manifest: null as Manifest | null }}
    calculateMetadata={async () => {
      const manifest: Manifest = await (await fetch(staticFile("manifest.json"))).json();
      return { durationInFrames: manifest.totalFrames, props: { manifest } };
    }}
  />
);

registerRoot(Root);
