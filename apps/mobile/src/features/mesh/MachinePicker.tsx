import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { View } from "react-native";

import { NoliMesh, type NodeStatus, type PeerTransport } from "../../../modules/noli-mesh";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { SettingsSection } from "../settings/components/SettingsSection";
import type { MeshCommands } from "./hooks";
import {
  pickerList,
  runAutoDiscovery,
  runManualDiscovery,
  shouldAutoDiscoverRemote,
} from "./pairing";

/**
 * Step 3 of pairing: already-paired machines, then discovered Noli machines, each with Pair.
 * Auto-discovery on open runs strictly over Tailscale/Headscale when online; unpaired LAN probing
 * (`discoverLan`) runs only when explicitly triggered by the user.
 */
export function MachinePicker(props: {
  readonly status: NodeStatus;
  readonly commands: MeshCommands;
  readonly onPair: (instanceId: string) => void;
  /** Offers "Scan a pairing code" when set. */
  readonly onScanCode?: (() => void) | undefined;
  /**
   * Probes the tailnet as the list opens; false while a Pair again is about to start, which the
   * probe would hold up as busy. Its own button probes after.
   */
  readonly lookFirst?: boolean;
}) {
  const gt = useGT();
  const { commands } = props;
  const [searched, setSearched] = useState(false);
  const [pairingWith, setPairingWith] = useState<string | null>(null);
  const list = pickerList(props.status);
  const searching = commands.busy === "discover";
  const tailscaleOnline = shouldAutoDiscoverRemote(props.status);

  const discoverRemote = () =>
    void commands
      .run("discover", async () => {
        await runAutoDiscovery(props.status, NoliMesh);
      })
      .then((ok) => ok && setSearched(true));

  const discoverManual = () =>
    void commands
      .run("discover", async () => {
        await runManualDiscovery(props.status, NoliMesh);
      })
      .then((ok) => ok && setSearched(true));

  // Auto-look runs strictly over remote tailnet; never invokes discoverLan() automatically.
  const looked = useRef(false);
  const lookOnce = useEffectEvent(() => {
    if (looked.current || searched || !tailscaleOnline) return;
    looked.current = true;
    discoverRemote();
  });
  const mayLook = props.lookFirst !== false && commands.busy === null && tailscaleOnline;
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- probes the tailnet once when the list opens while remote access is online
  useEffect(() => {
    if (mayLook) lookOnce();
  }, [mayLook]);

  const presence = (online: boolean | null) =>
    online === true
      ? gt({ context: "a machine seen on the network now" })`Online`
      : online === false
        ? gt({ context: "a machine not seen now" })`Offline`
        : gt`Not seen`;

  const transportLabel = (transports: readonly PeerTransport[] | undefined) => {
    if (transports === undefined || transports.length === 0) return null;
    if (transports.includes("lan") && transports.includes("tailscale")) {
      return gt`Local network and remote`;
    }
    return transports.includes("lan") ? gt`Local network` : gt`Remote`;
  };

  return (
    <View className="gap-6">
      {list.paired.length > 0 ? (
        <SettingsSection title={gt({ context: "machines already paired with this phone" })`Paired`}>
          {list.paired.map((machine) => (
            <ListRowLayout
              key={machine.instanceId}
              icon="desktopcomputer"
              label={machine.name}
              description={presence(machine.online)}
            />
          ))}
        </SettingsSection>
      ) : null}
      <SettingsSection
        title={gt`Available Noli machines`}
        footer={
          searched && !searching && list.discovered.length === 0
            ? gt`None found. A machine shows here only while Noli runs on it, with Noli Mesh on in its Settings › Environments › Noli Mesh and pairing open on this network.`
            : gt`Each machine approves this device in its own Noli app. Pairing one grants nothing on the others.`
        }
      >
        {list.discovered.map((machine) => {
          const via = transportLabel(machine.transports);
          return (
            <ListRowLayout
              key={machine.instanceId}
              icon="desktopcomputer"
              label={machine.name}
              description={
                machine.matches === null
                  ? undefined
                  : machine.matchOnline
                    ? gt`Same name or device as the paired ${{ machine: machine.matches }}, which answers too, so this is another machine.`
                    : gt`Same name or device as the paired ${{ machine: machine.matches }}, with a new key. Pair it only if Noli was reset or reinstalled there.`
              }
              meta={
                via ? (
                  <Text textRole="caption" className="text-foreground-muted">
                    {via}
                  </Text>
                ) : undefined
              }
              accessory={
                <Button
                  size="compact"
                  tone={machine.matches === null || machine.matchOnline ? "primary" : "secondary"}
                  label={gt`Pair`}
                  accessibilityLabel={gt`Pair with ${{ machine: machine.name }}`}
                  disabled={commands.busy !== null}
                  loading={commands.busy === "pair" && pairingWith === machine.instanceId}
                  onPress={() => {
                    setPairingWith(machine.instanceId);
                    props.onPair(machine.instanceId);
                  }}
                />
              }
            />
          );
        })}
        {searching ? (
          <ListRowLayout
            label={gt`Looking for Noli machines…`}
            accessory={<AppActivityIndicator />}
          />
        ) : (
          <ListActionRow
            icon="magnifyingglass"
            label={searched ? gt`Look for machines again` : gt`Look for machines`}
            disabled={commands.busy !== null}
            onPress={discoverManual}
          />
        )}
        {props.onScanCode === undefined ? null : (
          <ListActionRow
            icon="qrcode.viewfinder"
            label={gt`Scan a pairing code`}
            disabled={commands.busy === "pair"}
            onPress={props.onScanCode}
          />
        )}
      </SettingsSection>
    </View>
  );
}
