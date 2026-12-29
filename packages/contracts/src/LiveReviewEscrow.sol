// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {PCToken} from "./PCToken.sol";

/// @notice Single-group escrow for the scripted local feed. Its fixed policy
/// covers one challenge and one paid appeal after a sustained challenge.
/// As in the local API, an overturn returns only the appeal bond. The first
/// ruling's transfers remain final and further question review is off-chain.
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
        Overturned
    }

    struct Question {
        address proposer;
        address challenger;
        Stage stage;
    }

    uint256 public constant PROPOSAL = 100 ether;
    uint256 public constant CHALLENGE = 50 ether;
    uint256 public constant APPEAL = 5 ether;
    uint256 public constant FEE = 5 ether;

    PCToken public immutable token;
    address public immutable treasury;
    address public immutable curator;
    address public immutable appealJuror;
    mapping(bytes32 => Question) public questions;
    uint256 public held;

    event StageChanged(bytes32 indexed question, address indexed actor, Stage stage, uint256 held);

    constructor(PCToken token_, address treasury_, address curator_, address appealJuror_) {
        require(address(token_).code.length > 0 && token_.decimals() == 18, "Review: token");
        require(treasury_ != address(0) && curator_ != address(0) && appealJuror_ != address(0), "Review: role");
        require(treasury_ != curator_ && treasury_ != appealJuror_ && curator_ != appealJuror_, "Review: conflict");
        token = token_;
        treasury = treasury_;
        curator = curator_;
        appealJuror = appealJuror_;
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
        if (sustained) {
            q.stage = Stage.Sustained;
            _pay(q.challenger, CHALLENGE);
            _pay(q.challenger, PROPOSAL - FEE);
        } else {
            // The proposal bond stays in escrow until the poll opens.
            q.stage = Stage.Rejected;
            _pay(q.proposer, CHALLENGE - FEE);
        }
        _pay(treasury, FEE);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function appeal(bytes32 question) external {
        Question storage q = questions[question];
        require(q.stage == Stage.Sustained, "Review: stage");
        require(msg.sender == q.proposer, "Review: appellant");
        q.stage = Stage.Appealed;
        _post(APPEAL);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function uphold(bytes32 question) external {
        _decideAppeal(question, Stage.Upheld);
    }

    function overturn(bytes32 question) external {
        _decideAppeal(question, Stage.Overturned);
    }

    function _decideAppeal(bytes32 question, Stage outcome) private {
        require(msg.sender == appealJuror, "Review: appeal juror");
        Question storage q = questions[question];
        require(q.stage == Stage.Appealed, "Review: stage");
        q.stage = outcome;
        _pay(outcome == Stage.Upheld ? treasury : q.proposer, APPEAL);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function open(bytes32 question) external {
        require(msg.sender == curator, "Review: curator");
        Question storage q = questions[question];
        require(q.stage == Stage.Proposed || q.stage == Stage.Rejected, "Review: stage");
        q.stage = Stage.Open;
        _pay(q.proposer, PROPOSAL);
        emit StageChanged(question, msg.sender, q.stage, held);
    }

    function _post(uint256 amount) private {
        require(msg.sender != curator && msg.sender != appealJuror && msg.sender != treasury, "Review: conflict");
        held += amount;
        require(token.transferFrom(msg.sender, address(this), amount), "Review: deposit");
    }

    function _pay(address recipient, uint256 amount) private {
        held -= amount;
        require(token.transfer(recipient, amount), "Review: payout");
    }
}
