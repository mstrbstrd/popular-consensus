import { AppFrame } from "../../components/AppFrame";
import { Inbox } from "./Inbox";
import "./inbox.css";

export default function InboxPage() {
  return <AppFrame active="inbox"><Inbox /></AppFrame>;
}
