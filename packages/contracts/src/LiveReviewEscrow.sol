// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {PCToken} from "./PCToken.sol";

/// @notice Single-group escrow for the scripted local feed. Its fixed policy
/// covers one challenge and one paid appeal by the losing party. Rulings
/// never move funds. The final ruling controls all payouts at settlement.
contract LiveReviewEscrow {
    enum Stage {
        None,
        Proposed,
        Challenged,
        Sustained,
        Rejected,
        Appealed,
        Upheld,
        Open,
        Overturned,
        Settled,
        Refunded
    }

    struct Question {
        address proposer;
        address challenger;
        Stage stage;
        uint64 appealClosesAt;
        bool sustained;
    }

    enum Tier {
        Primary,
        Reserve,
        Council
    }

    enum CouncilVote {
        None,
        Uphold,
        Overturn
    }

    // Each appeal advances independently through three preappointed rosters.
    // The worker verifies outside community appointments through the API.
    struct Hearing {
        uint256 index;
        uint64 escalationAt;
        uint64 councilAt;
        Tier tier;
    }

    // Filing fixes both deadlines, including when no curator or reviewer
    // performs the intervening handoffs. No action resets either clock.
    struct FinalReview {
        uint64 arbitrationAt;
        uint64 refundAt;
        bool cleared;
    }

    uint256 public constant PROPOSAL = 100 ether;
    uint256 public constant CHALLENGE = 50 ether;
    uint256 public constant APPEAL = 5 ether;
    uint256 public constant FEE = 5 ether;
    uint256 public constant APPEAL_WINDOW = 15 seconds;
    uint256 public constant RESERVE_DELAY = 8 seconds;
    uint256 public constant COUNCIL_DELAY = 12 seconds;
    uint256 public constant ARBITRATION_DELAY = 72 seconds;
    uint256 public constant ARBITRATION_WINDOW = 18 seconds;

    PCToken public immutable token;
    address public immutable treasury;
    address public immutable curator;
    address public immutable arbitrator;
    address[] public primaryJurors;
    address[] public reserveJurors;
    address[] public councilJurors;
    mapping(address => bool) private onRoster;
    mapping(bytes32 => Question) public questions;
    mapping(bytes32 => Hearing) public hearings;
    mapping(bytes32 => FinalReview) public finalReviews;
    mapping(bytes32 => address[3]) public councilSeats;
    mapping(bytes32 => mapping(address => CouncilVote)) public councilVotes;
    uint256 public held;

    event StageChanged(bytes32 indexed question, address indexed actor, Stage stage, uint256 held);
    event JurorWithdrew(bytes32 indexed question, address indexed juror, uint64 escalationAt);
    event ReserveAssigned(bytes32 indexed question, address indexed juror);
    event CouncilScheduled(bytes32 indexed question, uint64 councilAt);
    event CouncilAssigned(bytes32 indexed question, address[3] members, address expiredReserve);
    event CouncilSeatChanged(bytes32 indexed question, address indexed previous, address successor);
    event CouncilVoted(
        bytes32 indexed question, address indexed member, CouncilVote vote, uint8 uphold, uint8 overturn
    );
    event ArbitrationScheduled(
        bytes32 indexed question, address indexed arbitrator, uint64 arbitrationAt, uint64 refundAt
    );
    event ArbitratorCleared(bytes32 indexed question, address indexed arbitrator);
    event Arbitrated(bytes32 indexed question, address indexed arbitrator, bool overturned);
    event AppealExpired(bytes32 indexed question, address indexed appellant, uint64 refundAt);

    constructor(
        PCToken token_,
        address treasury_,
        address curator_,
        address[] memory primaries,
        address[] memory reserves,
        address[] memory council,
        address arbitrator_
    ) {
        require(address(token_).code.length > 0 && token_.decimals() == 18, "Review: token");
        require(treasury_ != address(0) && curator_ != address(0) && primaries.length > 0, "Review: role");
        require(treasury_ != curator_, "Review: conflict");
        token = token_;
        treasury = treasury_;
        curator = curator_;
        // A group without an outside appointment still has a refund deadline.
        require(arbitrator_ != curator_ && arbitrator_ != treasury_, "Review: conflict");
        arbitrator = arbitrator_;
        if (arbitrator_ != address(0)) onRoster[arbitrator_] = true;
        _appoint(primaryJurors, primaries);
        _appoint(reserveJurors, reserves);
        _appoint(councilJurors, council);
        require(council.length == 0 || council.length >= 3, "Review: council size");
    }

    function _appoint(address[] storage roster, address[] memory members) private {
        for (uint256 i; i < members.length; ++i) {
            address juror = members[i];
            require(juror != address(0), "Review: role");
            require(juror != curator && juror != treasury && !onRoster[juror], "Review: conflict");
            onRoster[juror] = true;
            roster.push(juror);
        }
    }

    function assignedJuror(bytes32 question) public view returns (address) {
        if (questions[question].stage != Stage.Appealed || block.timestamp >= finalReviews[question].arbitrationAt) {
            return address(0);
        }
        Hearing storage h = hearings[question];
        if (h.tier == Tier.Council || (h.councilAt != 0 && block.timestamp >= h.councilAt)) return address(0);
        address[] storage roster = h.tier == Tier.Primary ? primaryJurors : reserveJurors;
        return h.index < roster.length ? roster[h.index] : address(0);
    }

    function _scheduleCouncil(bytes32 question, uint256 startsAt) private {
        if (councilJurors.length == 0) return;
        uint64 councilAt = uint64(startsAt + COUNCIL_DELAY);
        hearings[question].councilAt = councilAt;
        emit CouncilScheduled(question, councilAt);
    }

    /// Recusals advance the current roster without moving funds or
    /// resetting either clock. A missing reserve roster skips assignment.
    function withdrawJuror(bytes32 question) external {
        Hearing storage h = hearings[question];
        if (h.tier == Tier.Council) {
            uint256 seat = _councilSeat(question);
            address successor = h.index < councilJurors.length ? councilJurors[h.index++] : address(0);
            councilSeats[question][seat] = successor;
            delete councilVotes[question][msg.sender];
            emit CouncilSeatChanged(question, msg.sender, successor);
        } else {
            require(msg.sender == assignedJuror(question), "Review: appeal juror");
            ++h.index;
            if (h.tier == Tier.Primary && h.index == primaryJurors.length) {
                h.escalationAt = uint64(block.timestamp + RESERVE_DELAY);
                if (reserveJurors.length == 0) _scheduleCouncil(question, h.escalationAt);
            }
        }
        emit JurorWithdrew(question, msg.sender, h.escalationAt);
        emit StageChanged(question, msg.sender, Stage.Appealed, held);
    }

    /// The curator can trigger the scheduled handoff but cannot select
    /// another reviewer or resolve the appeal on behalf of the reserve.
    function escalate(bytes32 question) external {
        require(msg.sender == curator, "Review: curator");
        require(questions[question].stage == Stage.Appealed, "Review: stage");
        Hearing storage h = hearings[question];
        require(h.tier == Tier.Primary && h.index == primaryJurors.length && reserveJurors.length > 0, "Review: roster");
        require(block.timestamp < finalReviews[question].arbitrationAt, "Review: arbitration");
        require(block.timestamp >= h.escalationAt, "Review: wait");
        h.tier = Tier.Reserve;
        h.index = 0;
        _scheduleCouncil(question, block.timestamp);
        emit ReserveAssigned(question, reserveJurors[0]);
        emit StageChanged(question, msg.sender, Stage.Appealed, held);
    }

    /// The same deadline covers all reserve withdrawals and nonresponse.
    /// Record a lapsed reserve separately from a signed withdrawal.
    function conveneCouncil(bytes32 question) external {
        require(msg.sender == curator, "Review: curator");
        require(questions[question].stage == Stage.Appealed, "Review: stage");
        Hearing storage h = hearings[question];
        require(h.tier != Tier.Council && h.councilAt != 0, "Review: roster");
        require(block.timestamp < finalReviews[question].arbitrationAt, "Review: arbitration");
        require(block.timestamp >= h.councilAt, "Review: wait");
        address expiredReserve = h.index < reserveJurors.length ? reserveJurors[h.index] : address(0);
        h.tier = Tier.Council;
        h.index = 3;
        councilSeats[question] = [councilJurors[0], councilJurors[1], councilJurors[2]];
        emit CouncilAssigned(question, councilSeats[question], expiredReserve);
        emit StageChanged(question, msg.sender, Stage.Appealed, held);
    }

    function _councilSeat(bytes32 question) private view returns (uint256) {
        require(questions[question].stage == Stage.Appealed, "Review: stage");
        require(hearings[question].tier == Tier.Council, "Review: no council");
        require(block.timestamp < finalReviews[question].arbitrationAt, "Review: arbitration");
        for (uint256 i; i < 3; ++i) {
            if (councilSeats[question][i] == msg.sender) return i;
        }
        revert("Review: council member");
    }

    /// Only current seats count. A withdrawal voids that member's ballot.
    /// Two matching signatures resolve the case without moving any funds.
    function voteCouncil(bytes32 question, bool overturnRuling) external {
        _councilSeat(question);
        require(councilVotes[question][msg.sender] == CouncilVote.None, "Review: already voted");
        CouncilVote vote = overturnRuling ? CouncilVote.Overturn : CouncilVote.Uphold;
        councilVotes[question][msg.sender] = vote;
        uint8 upholdCount;
        uint8 overturnCount;
        for (uint256 i; i < 3; ++i) {
            address member = councilSeats[question][i];
            require(member != address(0), "Review: vacant seat");
            CouncilVote ballot = councilVotes[question][member];
            if (ballot == CouncilVote.Uphold) ++upholdCount;
            if (ballot == CouncilVote.Overturn) ++overturnCount;
        }
        emit CouncilVoted(question, msg.sender, vote, upholdCount, overturnCount);
        Question storage q = questions[question];
        if (upholdCount == 2) q.stage = Stage.Upheld;
        if (overturnCount == 2) {
            q.stage = Stage.Overturned;
            q.sustained = !q.sustained;
        }
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function propose(bytes32 question) external {
        require(question != bytes32(0), "Review: question");
        Question storage q = questions[question];
        require(q.stage == Stage.None, "Review: stage");
        q.proposer = msg.sender;
        q.stage = Stage.Proposed;
        _post(PROPOSAL);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function challenge(bytes32 question) external {
        Question storage q = questions[question];
        require(q.stage == Stage.Proposed, "Review: stage");
        require(msg.sender != q.proposer, "Review: party");
        q.challenger = msg.sender;
        q.stage = Stage.Challenged;
        _post(CHALLENGE);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function rule(bytes32 question, bool sustained) external {
        require(msg.sender == curator, "Review: curator");
        Question storage q = questions[question];
        require(q.stage == Stage.Challenged, "Review: stage");
        q.stage = sustained ? Stage.Sustained : Stage.Rejected;
        q.sustained = sustained;
        q.appealClosesAt = uint64(block.timestamp + APPEAL_WINDOW);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function appeal(bytes32 question) external {
        Question storage q = questions[question];
        require(q.stage == Stage.Sustained || q.stage == Stage.Rejected, "Review: stage");
        require(block.timestamp < q.appealClosesAt, "Review: late appeal");
        require(msg.sender == (q.sustained ? q.proposer : q.challenger), "Review: appellant");
        q.stage = Stage.Appealed;
        _post(APPEAL);
        uint64 arbitrationAt = uint64(block.timestamp + ARBITRATION_DELAY);
        uint64 refundAt = uint64(arbitrationAt + ARBITRATION_WINDOW);
        finalReviews[question] = FinalReview(arbitrationAt, refundAt, false);
        emit ArbitrationScheduled(question, arbitrator, arbitrationAt, refundAt);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function uphold(bytes32 question) external {
        _decideAppeal(question, Stage.Upheld);
    }

    function overturn(bytes32 question) external {
        _decideAppeal(question, Stage.Overturned);
    }

    function _decideAppeal(bytes32 question, Stage outcome) private {
        Question storage q = questions[question];
        require(q.stage == Stage.Appealed, "Review: stage");
        require(msg.sender == assignedJuror(question), "Review: appeal juror");
        q.stage = outcome;
        if (outcome == Stage.Overturned) q.sustained = !q.sustained;
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function _requireArbitrator(bytes32 question) private view {
        require(questions[question].stage == Stage.Appealed, "Review: stage");
        require(arbitrator != address(0) && msg.sender == arbitrator, "Review: arbitrator");
        FinalReview storage review = finalReviews[question];
        require(block.timestamp >= review.arbitrationAt, "Review: wait");
        require(block.timestamp < review.refundAt, "Review: expired");
    }

    /// @notice Only the preappointed outside signer can attest to having
    /// no conflict on this particular case. No curator transaction is needed.
    function clearArbitrationConflict(bytes32 question) external {
        _requireArbitrator(question);
        FinalReview storage review = finalReviews[question];
        require(!review.cleared, "Review: already cleared");
        review.cleared = true;
        emit ArbitratorCleared(question, msg.sender);
        emit StageChanged(question, msg.sender, Stage.Appealed, held);
    }

    function arbitrate(bytes32 question, bool overturnRuling) external {
        _requireArbitrator(question);
        require(finalReviews[question].cleared, "Review: disclosure");
        Question storage q = questions[question];
        q.stage = overturnRuling ? Stage.Overturned : Stage.Upheld;
        if (overturnRuling) q.sustained = !q.sustained;
        emit Arbitrated(question, msg.sender, overturnRuling);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    /// @notice At expiry anyone can return each deposit exactly once.
    /// A missing ruling makes no winner and never opens a poll.
    function refundExpired(bytes32 question) external {
        Question storage q = questions[question];
        require(q.stage == Stage.Appealed, "Review: stage");
        uint64 refundAt = finalReviews[question].refundAt;
        require(block.timestamp >= refundAt, "Review: wait");
        address appellant = q.sustained ? q.proposer : q.challenger;
        q.stage = Stage.Refunded;
        _pay(q.proposer, PROPOSAL);
        _pay(q.challenger, CHALLENGE);
        _pay(appellant, APPEAL);
        emit AppealExpired(question, appellant, refundAt);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    /// @notice Anyone can trigger the fixed transfers after both conditions
    /// are met. An undecided appeal can only be refunded through refundExpired.
    function settle(bytes32 question) external {
        Question storage q = questions[question];
        Stage stage = q.stage;
        require(
            stage == Stage.Sustained || stage == Stage.Rejected || stage == Stage.Upheld || stage == Stage.Overturned,
            "Review: stage"
        );
        require(block.timestamp >= q.appealClosesAt, "Review: window open");
        q.stage = Stage.Settled;
        if (q.sustained) {
            _pay(q.challenger, CHALLENGE);
            _pay(q.challenger, PROPOSAL - FEE);
        } else {
            // The proposal bond stays in escrow until the poll opens.
            _pay(q.proposer, CHALLENGE - FEE);
        }
        _pay(treasury, FEE);
        if (stage == Stage.Upheld) _pay(treasury, APPEAL);
        if (stage == Stage.Overturned) _pay(q.sustained ? q.challenger : q.proposer, APPEAL);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function open(bytes32 question) external {
        require(msg.sender == curator, "Review: curator");
        Question storage q = questions[question];
        require(q.stage == Stage.Proposed || (q.stage == Stage.Settled && !q.sustained), "Review: stage");
        q.stage = Stage.Open;
        _pay(q.proposer, PROPOSAL);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function _post(uint256 amount) private {
        require(msg.sender != curator && !onRoster[msg.sender] && msg.sender != treasury, "Review: conflict");
        held += amount;
        require(token.transferFrom(msg.sender, address(this), amount), "Review: deposit");
    }

    function _pay(address recipient, uint256 amount) private {
        held -= amount;
        require(token.transfer(recipient, amount), "Review: payout");
    }
}
