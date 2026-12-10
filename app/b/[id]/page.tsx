import Workspace from "@/components/Workspace";
export default function SharedBrief({ params }: { params: { id: string } }) {
  return <Workspace sharedId={params.id} />;
}
