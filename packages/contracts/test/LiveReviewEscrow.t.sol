// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {LiveReviewEscrow} from "../src/LiveReviewEscrow.sol";
import {PCToken} from "../src/PCToken.sol";

interface ReviewVm {
    function prank(address sender) external;
    function warp(uint256 timestamp) external;
    function expectRevert(bytes calldata reason) external;
    function expectEmit(bool topic1, bool topic2, bool topic3, bool data, address emitter) external;
}

contract LiveReviewEscrowTest {
    ReviewVm constant VM = ReviewVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant AUTHOR = address(0x1001);
    address constant CHALLENGER = address(0x1002);
    address constant CURATOR = address(0x1003);
    address constant JUROR = address(0x1004);
    address constant TREASURY = address(0x1005);
    address constant SECOND_JUROR = address(0x1100);
    address constant RESERVE = address(0x1101);
    address constant SECOND_RESERVE = address(0x1102);
    address constant COUNCIL = address(0x1103);
    address constant SECOND_COUNCIL = address(0x1104);
    bytes32 constant Q = keccak256("water");
    bytes32 constant SECOND = keccak256("bench");
    PCToken token;
    LiveReviewEscrow escrow;

    event StageChanged(bytes32 indexed question, address indexed actor, LiveReviewEscrow.Stage stage, uint256 held);

    event JurorWithdrew(bytes32 indexed question, address indexed juror, uint64 escalationAt);
    event ReserveAssigned(bytes32 indexed question, address indexed juror);
    event CouncilScheduled(bytes32 indexed question, uint64 councilAt);
    event CouncilAssigned(bytes32 indexed question, address indexed juror, address expiredReserve);

    function _pair(address first, address second) private pure returns (address[] memory roster) {
        roster = new address[](2);
        roster[0] = first;
        roster[1] = second;
    }

    function setUp() public {
        token = new PCToken(1_000 ether);
        escrow = new LiveReviewEscrow(
            token,
            TREASURY,
            CURATOR,
            _pair(JUROR, SECOND_JUROR),
            _pair(RESERVE, SECOND_RESERVE),
            _pair(COUNCIL, SECOND_COUNCIL)
        );
        token.transfer(AUTHOR, 200 ether);
        token.transfer(CHALLENGER, 200 ether);
    }

    function _approve(address party, uint256 amount) private {
        VM.prank(party);
        token.approve(address(escrow), amount);
    }

    function _propose() private {
        _approve(AUTHOR, 100 ether);
        VM.prank(AUTHOR);
        escrow.propose(Q);
    }

    function _challenge() private {
        _propose();
        _approve(CHALLENGER, 50 ether);
        VM.prank(CHALLENGER);
        escrow.challenge(Q);
    }

    function _sustain() private {
        _challenge();
        VM.prank(CURATOR);
        escrow.rule(Q, true);
    }

    function _deadline() private view returns (uint64 deadline) {
        (,,, deadline,) = escrow.questions(Q);
    }

    function _appeal(address party) private {
        _approve(party, 5 ether);
        VM.prank(party);
        escrow.appeal(Q);
    }

    function _check(LiveReviewEscrow.Stage expected, uint256 locked, uint256 author, uint256 challenger, uint256 fees)
        private
        view
    {
        (address owner, address opponent, LiveReviewEscrow.Stage stage,,) = escrow.questions(Q);
        require(stage == expected, "wrong stage");
        require(owner == (expected == LiveReviewEscrow.Stage.None ? address(0) : AUTHOR), "wrong owner");
        if (expected == LiveReviewEscrow.Stage.None || expected == LiveReviewEscrow.Stage.Proposed) {
            require(opponent == address(0), "spurious challenger");
        } else if (expected != LiveReviewEscrow.Stage.Open) {
            require(opponent == CHALLENGER, "wrong challenger");
        }
        require(escrow.held() == locked && token.balanceOf(address(escrow)) == locked, "locked");
        require(token.balanceOf(AUTHOR) == author, "proposer");
        require(token.balanceOf(CHALLENGER) == challenger, "challenger");
        require(token.balanceOf(TREASURY) == fees, "treasury");
        require(token.balanceOf(address(this)) + locked + author + challenger + fees == token.totalSupply(), "supply");
    }

    function testDeploymentRequiresDistinctRoles() public {
        address[] memory primaries = _pair(JUROR, SECOND_JUROR);
        address[] memory reserves = _pair(RESERVE, SECOND_RESERVE);
        address[] memory empty = new address[](0);
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, CURATOR, primaries, reserves, _pair(JUROR, COUNCIL));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, CURATOR, primaries, reserves, _pair(COUNCIL, RESERVE));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, CURATOR, primaries, reserves, _pair(CURATOR, COUNCIL));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, CURATOR, primaries, reserves, _pair(COUNCIL, COUNCIL));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, CURATOR, _pair(CURATOR, JUROR), reserves, _pair(COUNCIL, SECOND_COUNCIL));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, TREASURY, primaries, reserves, _pair(COUNCIL, SECOND_COUNCIL));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(
            token, TREASURY, CURATOR, primaries, _pair(RESERVE, SECOND_JUROR), _pair(COUNCIL, SECOND_COUNCIL)
        );
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(token, TREASURY, CURATOR, _pair(JUROR, JUROR), reserves, _pair(COUNCIL, SECOND_COUNCIL));
        VM.expectRevert("Review: conflict");
        new LiveReviewEscrow(
            token, TREASURY, CURATOR, primaries, _pair(RESERVE, TREASURY), _pair(COUNCIL, SECOND_COUNCIL)
        );
        VM.expectRevert("Review: role");
        new LiveReviewEscrow(token, TREASURY, CURATOR, empty, reserves, _pair(COUNCIL, SECOND_COUNCIL));
        VM.expectRevert("Review: role");
        new LiveReviewEscrow(
            token, TREASURY, CURATOR, primaries, _pair(RESERVE, address(0)), _pair(COUNCIL, SECOND_COUNCIL)
        );
        VM.expectRevert("Review: token");
        new LiveReviewEscrow(PCToken(address(0)), TREASURY, CURATOR, primaries, empty, _pair(COUNCIL, SECOND_COUNCIL));
    }

    function testPostingNeedsAuthorizationAndFunds() public {
        VM.expectRevert("PC: allowance");
        VM.prank(AUTHOR);
        escrow.propose(Q);
        _check(LiveReviewEscrow.Stage.None, 0, 200 ether, 200 ether, 0);
        _propose();
        _approve(CHALLENGER, 49 ether);
        VM.expectRevert("PC: allowance");
        VM.prank(CHALLENGER);
        escrow.challenge(Q);
        _check(LiveReviewEscrow.Stage.Proposed, 100 ether, 100 ether, 200 ether, 0);

        VM.prank(CHALLENGER);
        token.transfer(address(this), 151 ether);
        _approve(CHALLENGER, 50 ether);
        VM.expectRevert("PC: balance");
        VM.prank(CHALLENGER);
        escrow.challenge(Q);
        require(token.allowance(CHALLENGER, address(escrow)) == 50 ether, "spent on failed post");
        _check(LiveReviewEscrow.Stage.Proposed, 100 ether, 100 ether, 49 ether, 0);
    }

    function testOnlyCuratorCanOpenOnceAndReturnProposal() public {
        VM.expectRevert("Review: question");
        VM.prank(AUTHOR);
        escrow.propose(bytes32(0));
        _propose();
        VM.expectRevert("Review: curator");
        VM.prank(AUTHOR);
        escrow.open(Q);
        VM.expectRevert("Review: stage");
        VM.prank(AUTHOR);
        escrow.propose(Q);
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Open, 0, 200 ether, 200 ether, 0);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        VM.expectRevert("Review: stage");
        VM.prank(CHALLENGER);
        escrow.challenge(Q);
        VM.expectRevert("Review: stage");
        VM.prank(AUTHOR);
        escrow.propose(Q);
    }

    function testPartiesAndDecisionMakersCannotOverlap() public {
        address[8] memory reserved =
            [CURATOR, JUROR, SECOND_JUROR, RESERVE, SECOND_RESERVE, COUNCIL, SECOND_COUNCIL, TREASURY];
        _propose();
        for (uint256 i; i < reserved.length; i++) {
            VM.expectRevert("Review: conflict");
            VM.prank(reserved[i]);
            escrow.propose(SECOND);
            VM.expectRevert("Review: conflict");
            VM.prank(reserved[i]);
            escrow.challenge(Q);
        }
        VM.expectRevert("Review: party");
        VM.prank(AUTHOR);
        escrow.challenge(Q);
        _check(LiveReviewEscrow.Stage.Proposed, 100 ether, 100 ether, 200 ether, 0);
    }

    function testRejectedChallengeRewardsAuthorButHoldsProposalUntilOpening() public {
        _challenge();
        _check(LiveReviewEscrow.Stage.Challenged, 150 ether, 100 ether, 150 ether, 0);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        VM.expectRevert("Review: curator");
        VM.prank(JUROR);
        escrow.rule(Q, false);
        VM.prank(CURATOR);
        escrow.rule(Q, false);
        _check(LiveReviewEscrow.Stage.Rejected, 150 ether, 100 ether, 150 ether, 0);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.rule(Q, true);
        VM.expectRevert("Review: appellant");
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        VM.expectRevert("Review: window open");
        escrow.settle(Q);
        VM.warp(_deadline());
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 100 ether, 145 ether, 150 ether, 5 ether);
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Open, 0, 245 ether, 150 ether, 5 ether);
    }

    function testDeadlineExcludesLateAppealAndPermitsExactlyOneSettlement() public {
        _sustain();
        uint64 deadline = _deadline();
        require(deadline == block.timestamp + 15 seconds, "deadline");
        VM.warp(deadline - 1);
        VM.expectRevert("Review: window open");
        escrow.settle(Q);
        _approve(AUTHOR, 5 ether);
        VM.warp(deadline);
        VM.expectRevert("Review: late appeal");
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        _check(LiveReviewEscrow.Stage.Sustained, 150 ether, 100 ether, 150 ether, 0);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit StageChanged(Q, address(this), LiveReviewEscrow.Stage.Settled, 0);
        escrow.settle(Q);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        VM.expectRevert("Review: stage");
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 100 ether, 295 ether, 5 ether);
    }

    function testSustainedChallengeAndPaidAppealRequireDifferentAdjudicators() public {
        _sustain();
        _check(LiveReviewEscrow.Stage.Sustained, 150 ether, 100 ether, 150 ether, 0);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        VM.expectRevert("Review: appellant");
        VM.prank(CHALLENGER);
        escrow.appeal(Q);
        uint64 deadline = _deadline();
        VM.warp(deadline - 1);
        _appeal(AUTHOR);
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
        VM.warp(deadline + 1 days);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        address[4] memory excluded = [CURATOR, AUTHOR, CHALLENGER, TREASURY];
        for (uint256 i; i < excluded.length; i++) {
            VM.expectRevert("Review: appeal juror");
            VM.prank(excluded[i]);
            escrow.uphold(Q);
        }
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit StageChanged(Q, JUROR, LiveReviewEscrow.Stage.Upheld, 155 ether);
        VM.prank(JUROR);
        escrow.uphold(Q);
        VM.expectRevert("Review: stage");
        VM.prank(JUROR);
        escrow.uphold(Q);
        VM.expectRevert("Review: stage");
        VM.prank(JUROR);
        escrow.overturn(Q);
        VM.expectRevert("Review: stage");
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        require(_deadline() == deadline, "changed deadline");
        _check(LiveReviewEscrow.Stage.Upheld, 155 ether, 95 ether, 150 ether, 0);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testEarlyOverturnPreservesProposalAndWaitsForDeadlineBeforePayingAuthor() public {
        _sustain();
        VM.expectRevert("Review: stage");
        VM.prank(JUROR);
        escrow.overturn(Q);
        uint64 deadline = _deadline();
        _appeal(AUTHOR);
        address[4] memory excluded = [CURATOR, AUTHOR, CHALLENGER, TREASURY];
        for (uint256 i; i < excluded.length; i++) {
            VM.expectRevert("Review: appeal juror");
            VM.prank(excluded[i]);
            escrow.overturn(Q);
        }
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit StageChanged(Q, JUROR, LiveReviewEscrow.Stage.Overturned, 155 ether);
        VM.prank(JUROR);
        escrow.overturn(Q);
        VM.expectRevert("Review: stage");
        VM.prank(JUROR);
        escrow.overturn(Q);
        VM.expectRevert("Review: stage");
        VM.prank(JUROR);
        escrow.uphold(Q);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        VM.expectRevert("Review: stage");
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        require(_deadline() == deadline, "changed deadline");
        VM.warp(deadline - 1);
        VM.expectRevert("Review: window open");
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Overturned, 155 ether, 95 ether, 150 ether, 0);
        VM.warp(deadline);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 100 ether, 145 ether, 150 ether, 5 ether);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Open, 0, 245 ether, 150 ether, 5 ether);
    }

    function testChallengerWinsAppealOfRejectedChallenge() public {
        _challenge();
        VM.prank(CURATOR);
        escrow.rule(Q, false);
        _appeal(CHALLENGER);
        VM.prank(JUROR);
        escrow.overturn(Q);
        _check(LiveReviewEscrow.Stage.Overturned, 155 ether, 100 ether, 145 ether, 0);
        VM.warp(_deadline());
        escrow.settle(Q);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 100 ether, 295 ether, 5 ether);
    }

    function testChallengerLosesAppealOfRejectedChallenge() public {
        _challenge();
        VM.prank(CURATOR);
        escrow.rule(Q, false);
        _appeal(CHALLENGER);
        VM.prank(JUROR);
        escrow.uphold(Q);
        _check(LiveReviewEscrow.Stage.Upheld, 155 ether, 100 ether, 145 ether, 0);
        VM.warp(_deadline());
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 100 ether, 145 ether, 145 ether, 10 ether);
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Open, 0, 245 ether, 145 ether, 10 ether);
    }

    function testUnfundedAppealCannotUseAnotherQuestionsEscrow() public {
        _sustain();
        _approve(AUTHOR, 105 ether);
        VM.prank(AUTHOR);
        escrow.propose(SECOND);
        VM.expectRevert("PC: balance");
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        _check(LiveReviewEscrow.Stage.Sustained, 250 ether, 0, 150 ether, 0);
        VM.prank(CURATOR);
        escrow.open(SECOND);
        VM.prank(AUTHOR);
        escrow.appeal(Q);
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
    }

    function _withdrawBoth() private returns (uint64 deadline) {
        _sustain();
        _appeal(AUTHOR);
        require(escrow.assignedJuror(Q) == JUROR, "wrong initial juror");
        VM.prank(JUROR);
        escrow.withdrawJuror(Q);
        require(escrow.assignedJuror(Q) == SECOND_JUROR, "wrong replacement juror");
        VM.warp(block.timestamp + 2 seconds);
        deadline = uint64(block.timestamp + 8 seconds);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit JurorWithdrew(Q, SECOND_JUROR, deadline);
        VM.prank(SECOND_JUROR);
        escrow.withdrawJuror(Q);
        require(escrow.assignedJuror(Q) == address(0), "reserve too soon");
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
    }

    function testPrimaryCanWithdrawOnlySelfAndAnotherPrimaryCanStillRule() public {
        _sustain();
        _appeal(AUTHOR);
        address[4] memory other = [CURATOR, AUTHOR, SECOND_JUROR, RESERVE];
        for (uint256 i; i < other.length; ++i) {
            VM.expectRevert("Review: appeal juror");
            VM.prank(other[i]);
            escrow.withdrawJuror(Q);
        }
        VM.prank(JUROR);
        escrow.withdrawJuror(Q);
        (, uint64 escalationAt,,) = escrow.hearings(Q);
        require(escalationAt == 0, "primary still eligible");
        VM.warp(_deadline() + 1 days);
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.escalate(Q);
        VM.expectRevert("Review: appeal juror");
        VM.prank(JUROR);
        escrow.withdrawJuror(Q);
        VM.expectRevert("Review: appeal juror");
        VM.prank(JUROR);
        escrow.uphold(Q);
        VM.prank(SECOND_JUROR);
        escrow.uphold(Q);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testEscalationWaitsFromLastWithdrawalAndRejectsSubstitutions() public {
        uint64 deadline = _withdrawBoth();
        uint64 appealDeadline = _deadline();
        VM.warp(deadline - 1);
        VM.expectRevert("Review: wait");
        VM.prank(CURATOR);
        escrow.escalate(Q);
        VM.warp(deadline);
        VM.expectRevert("Review: appeal juror");
        VM.prank(RESERVE);
        escrow.uphold(Q);
        VM.expectRevert("Review: curator");
        VM.prank(RESERVE);
        escrow.escalate(Q);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit ReserveAssigned(Q, RESERVE);
        VM.prank(CURATOR);
        escrow.escalate(Q);
        require(escrow.assignedJuror(Q) == RESERVE && _deadline() == appealDeadline, "wrong reserve or deadline");
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.escalate(Q);
        address[4] memory excluded = [JUROR, SECOND_JUROR, CURATOR, SECOND_RESERVE];
        for (uint256 i; i < excluded.length; ++i) {
            VM.expectRevert("Review: appeal juror");
            VM.prank(excluded[i]);
            escrow.uphold(Q);
        }
        VM.prank(RESERVE);
        escrow.uphold(Q);
        VM.expectRevert("Review: window open");
        escrow.settle(Q);
        VM.warp(appealDeadline);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testOverdueAppealStaysLockedThroughReserveRecusalAndOverturn() public {
        _withdrawBoth();
        VM.warp(_deadline() + 1 days);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        VM.prank(CURATOR);
        escrow.escalate(Q);
        VM.prank(RESERVE);
        escrow.withdrawJuror(Q);
        require(escrow.assignedJuror(Q) == SECOND_RESERVE, "reserve order");
        VM.expectRevert("Review: appeal juror");
        VM.prank(RESERVE);
        escrow.overturn(Q);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
        VM.prank(SECOND_RESERVE);
        escrow.overturn(Q);
        escrow.settle(Q);
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Open, 0, 245 ether, 150 ether, 5 ether);
    }

    function testExhaustedReservesCannotRestartTheRosterOrReleaseFunds() public {
        _withdrawBoth();
        VM.warp(_deadline());
        VM.prank(CURATOR);
        escrow.escalate(Q);
        VM.prank(RESERVE);
        escrow.withdrawJuror(Q);
        VM.prank(SECOND_RESERVE);
        escrow.withdrawJuror(Q);
        require(escrow.assignedJuror(Q) == address(0), "unexpected fallback");
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.escalate(Q);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
    }

    function _enterReserve() private returns (uint64 councilAt) {
        uint64 reserveAt = _withdrawBoth();
        VM.warp(reserveAt + 3);
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        councilAt = uint64(block.timestamp + 12 seconds);
        VM.expectEmit(true, false, false, true, address(escrow));
        emit CouncilScheduled(Q, councilAt);
        VM.prank(CURATOR);
        escrow.escalate(Q);
        (,, uint64 scheduled, LiveReviewEscrow.Tier tier) = escrow.hearings(Q);
        require(tier == LiveReviewEscrow.Tier.Reserve && councilAt == scheduled, "missing deadline");
    }

    function _enterCouncil(uint64 deadline, address expired) private {
        VM.warp(deadline - 1);
        VM.expectRevert("Review: wait");
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        VM.warp(deadline);
        require(escrow.assignedJuror(Q) == address(0), "reserve authority persisted");
        VM.expectRevert("Review: appeal juror");
        VM.prank(COUNCIL);
        escrow.uphold(Q);
        VM.expectRevert("Review: curator");
        VM.prank(COUNCIL);
        escrow.conveneCouncil(Q);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit CouncilAssigned(Q, COUNCIL, expired);
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        require(escrow.assignedJuror(Q) == COUNCIL, "wrong council juror");
        address[5] memory excluded = [RESERVE, SECOND_RESERVE, JUROR, CURATOR, SECOND_COUNCIL];
        for (uint256 i; i < excluded.length; ++i) {
            VM.expectRevert("Review: appeal juror");
            VM.prank(excluded[i]);
            escrow.overturn(Q);
        }
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
    }

    function testReserveWithdrawalsNeverResetCouncilDeadlineOrReleaseFunds() public {
        uint64 councilAt = _enterReserve();
        VM.warp(block.timestamp + 2);
        VM.prank(RESERVE);
        escrow.withdrawJuror(Q);
        VM.warp(block.timestamp + 3);
        VM.prank(SECOND_RESERVE);
        escrow.withdrawJuror(Q);
        (,, uint64 deadline,) = escrow.hearings(Q);
        require(deadline == councilAt, "deadline changed");
        _enterCouncil(councilAt, address(0));
        VM.prank(COUNCIL);
        escrow.uphold(Q);
        _check(LiveReviewEscrow.Stage.Upheld, 155 ether, 95 ether, 150 ether, 0);
        escrow.settle(Q);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testSilentReserveCannotRaceCouncilAtDeadline() public {
        uint64 councilAt = _enterReserve();
        VM.warp(councilAt);
        VM.expectRevert("Review: appeal juror");
        VM.prank(RESERVE);
        escrow.uphold(Q);
        VM.expectRevert("Review: appeal juror");
        VM.prank(RESERVE);
        escrow.withdrawJuror(Q);
        VM.expectEmit(true, true, false, true, address(escrow));
        emit CouncilAssigned(Q, COUNCIL, RESERVE);
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        VM.warp(block.timestamp + 1 days);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        VM.prank(COUNCIL);
        escrow.overturn(Q);
        _check(LiveReviewEscrow.Stage.Overturned, 155 ether, 95 ether, 150 ether, 0);
        escrow.settle(Q);
        VM.prank(CURATOR);
        escrow.open(Q);
        _check(LiveReviewEscrow.Stage.Open, 0, 245 ether, 150 ether, 5 ether);
    }

    function testLastTimelyReserveVerdictPreventsCouncilAssignment() public {
        uint64 councilAt = _enterReserve();
        VM.warp(councilAt - 1);
        VM.prank(RESERVE);
        escrow.uphold(Q);
        VM.warp(councilAt);
        VM.expectRevert("Review: stage");
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testCouncilWithdrawalsCannotReturnCaseToPreviousJurors() public {
        uint64 councilAt = _enterReserve();
        VM.prank(RESERVE);
        escrow.withdrawJuror(Q);
        _enterCouncil(councilAt, SECOND_RESERVE);
        VM.prank(COUNCIL);
        escrow.withdrawJuror(Q);
        require(escrow.assignedJuror(Q) == SECOND_COUNCIL, "wrong council replacement");
        VM.prank(SECOND_COUNCIL);
        escrow.withdrawJuror(Q);
        VM.warp(block.timestamp + 1 days);
        require(escrow.assignedJuror(Q) == address(0), "no juror expected");
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        VM.expectRevert("Review: stage");
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Appealed, 155 ether, 95 ether, 150 ether, 0);
    }

    function testNoReserveRosterAllowsCouncilAfterBothDelays() public {
        escrow = new LiveReviewEscrow(
            token, TREASURY, CURATOR, _pair(JUROR, SECOND_JUROR), new address[](0), _pair(COUNCIL, SECOND_COUNCIL)
        );
        uint64 reserveAt = _withdrawBoth();
        _enterCouncil(reserveAt + 12, address(0));
        VM.prank(COUNCIL);
        escrow.uphold(Q);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testGroupWithoutCouncilKeepsReserveAuthority() public {
        escrow = new LiveReviewEscrow(
            token, TREASURY, CURATOR, _pair(JUROR, SECOND_JUROR), _pair(RESERVE, SECOND_RESERVE), new address[](0)
        );
        VM.warp(_withdrawBoth());
        VM.prank(CURATOR);
        escrow.escalate(Q);
        VM.warp(block.timestamp + 1 days);
        VM.expectRevert("Review: roster");
        VM.prank(CURATOR);
        escrow.conveneCouncil(Q);
        VM.prank(RESERVE);
        escrow.uphold(Q);
        escrow.settle(Q);
        _check(LiveReviewEscrow.Stage.Settled, 0, 95 ether, 295 ether, 10 ether);
    }

    function testOtherGroupCuratorHasNoAuthority() public {
        address otherCurator = address(0x1006);
        LiveReviewEscrow other = new LiveReviewEscrow(
            token, TREASURY, otherCurator, _pair(JUROR, SECOND_JUROR), new address[](0), _pair(COUNCIL, SECOND_COUNCIL)
        );
        _propose();
        VM.expectRevert("Review: curator");
        VM.prank(otherCurator);
        escrow.open(Q);
        VM.expectRevert("Review: stage");
        VM.prank(otherCurator);
        other.open(Q);
        require(other.held() == 0 && token.balanceOf(address(other)) == 0, "other group affected");
        _check(LiveReviewEscrow.Stage.Proposed, 100 ether, 100 ether, 200 ether, 0);
    }
}
