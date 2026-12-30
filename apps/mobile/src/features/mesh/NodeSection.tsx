import { type MeshCommands, type NodeView } from "./hooks";
import { MeshNetworkMap } from "./MeshNetworkMap";
import { RemoteAccessPanel } from "./RemoteAccessPanel";

export { ProblemNotice } from "./RetiredMachinesSection";

/**
 * Setup-mode node wrapper used by `PairingFlow` (First Run Step 2 and MeshPairing sheet):
 * renders the two-zone spatial network map (`mode="setup"`) and swaps cleanly in-place to
 * `RemoteAccessPanel` when the user taps Configure.
 */
export function NodeSection(props: {
  readonly view: NodeView;
  readonly commands: MeshCommands;
  /** Controlled by host screen so header / Android hardware Back cleanly unwinds Remote access. */
  readonly remoteOpen: boolean;
  readonly onRemoteOpenChange: (open: boolean) => void;
  /** Shown in First Run when Local network is active without remote access. */
  readonly onFindOnNetwork?: (() => void) | undefined;
}) {
  if (props.remoteOpen) {
    return <RemoteAccessPanel view={props.view} commands={props.commands} active />;
  }
  return (
    <MeshNetworkMap
      view={props.view}
      commands={props.commands}
      mode="setup"
      active
      onOpenRemote={() => props.onRemoteOpenChange(true)}
      onFindOnNetwork={props.onFindOnNetwork}
    />
  );
}
